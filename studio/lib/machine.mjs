import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { arch, cpus, homedir, platform, release, totalmem } from 'node:os';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const execute = promisify(execFile);
const wsl = platform() === 'linux' && /microsoft/i.test(release());
const windows = wsl || platform() === 'win32';
const GiB = 2 ** 30;
const quiet = async (fn) => {
  try {
    return await fn();
  } catch {
    return null;
  }
};

async function command(bin, args, timeout = 8000) {
  const { stdout, stderr } = await execute(bin, args, {
    timeout,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  return (args.includes('--estimate-only') ? stdout + '\n' + stderr : stdout.trim() || stderr.trim()).replace(
    new RegExp(String.fromCharCode(27) + "\\[[0-?]*[ -/]*[@-~]", 'g'),
    '',
  );
}

export function windowsHardware(data) {
  const gpu = data.gpus.filter((g) => g.bytes > 0).sort((a, b) => b.bytes - a.bytes)[0];
  return { hostMemoryBytes: data.ram, gpu: gpu?.name, gpuBytes: gpu?.bytes, unified: false };
}

export async function machine() {
  const info = {
    platform: wsl ? 'WSL2' : platform(),
    architecture: arch(),
    cpu: cpus()[0]?.model,
    cpuCount: cpus().length,
    memoryBytes: totalmem(),
    hostMemoryBytes: totalmem(),
  };
  const device = await quiet(async () => {
    if (windows) {
      const script = String.raw`$g=@(Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\*" -ErrorAction SilentlyContinue | Where-Object DriverDesc | ForEach-Object { @{name=$_.DriverDesc;bytes=$_.'HardwareInformation.qwMemorySize'} }); @{gpus=$g;ram=(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory} | ConvertTo-Json -Compress`;
      return windowsHardware(
        JSON.parse(await command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])),
      );
    }
    if (platform() === 'darwin' && arch() === 'arm64') {
      return { gpu: await command('sysctl', ['-n', 'machdep.cpu.brand_string']), unified: true };
    }
    const nv = await quiet(() =>
      command('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']),
    );
    if (nv) {
      const [gpu, mb] = nv.split('\n')[0].split(', ');
      return { gpu, gpuBytes: Number(mb) * 2 ** 20, unified: false };
    }
    for (const card of readdirSync('/sys/class/drm').filter((v) => /^card\d+$/.test(v))) {
      const file = '/sys/class/drm/' + card + '/device/mem_info_vram_total';
      if (existsSync(file))
        return { gpu: 'AMD ' + card, gpuBytes: Number(readFileSync(file, 'utf8')), unified: false };
    }
  });
  return { ...info, ...device };
}

export function budget(host) {
  const ram = host.hostMemoryBytes / GiB;
  // Leave room for desktop apps and the OS. Shared memory is counted once.
  const total = ram - Math.max(6, ram * 0.2);
  return { gpu: host.unified ? total : host.gpuBytes ? host.gpuBytes / GiB - 1.5 : null, total };
}

export function lms(args, timeout) {
  const name = windows ? 'lms.exe' : 'lms';
  const local = join(homedir(), '.lmstudio', 'bin', name);
  return command(process.env.LMS_BIN || (existsSync(local) ? local : name), args, timeout);
}

export function inventory(rows) {
  return rows
    .filter(
      (m) =>
        ['llm', 'vlm'].includes(m.type) &&
        typeof m.modelKey === 'string' &&
        /^[a-z0-9][a-z0-9._@/+:~-]*$/i.test(m.modelKey) &&
        !m.modelKey.endsWith(':cloud'),
    )
    .map((m) => ({
      key: m.modelKey,
      name: m.displayName,
      params: m.paramsString,
      format: m.format,
      quant: m.quantization?.name,
      sizeBytes: m.sizeBytes,
      maxContext: m.maxContextLength,
      variant: m.selectedVariant,
    }));
}

export async function inspect() {
  const [hardware, rows, status, active] = await Promise.all([
    machine(),
    quiet(async () => JSON.parse(await lms(['ls', '--json'], 20000))),
    quiet(async () => JSON.parse(await lms(['server', 'status', '--json']))),
    quiet(async () => JSON.parse(await lms(['ps', '--json']))),
  ]);
  return {
    hardware,
    available: Array.isArray(rows),
    models: inventory(rows || []),
    port: status?.running ? status.port : null,
    loaded: (active || []).map((m) => ({
      key: m.modelKey,
      id: m.identifier,
      context: m.contextLength,
      parallel: m.parallel,
    })),
  };
}

export function parseEstimate(text) {
  function read(kind) {
    const match = text.match(new RegExp(kind + ' Memory: +([0-9.]+) (GiB|MiB|GB|MB)', 'i'));
    if (!match) return null;
    return (Number(match[1]) * { GiB: GiB, MiB: 2 ** 20, GB: 1e9, MB: 1e6 }[match[2]]) / GiB;
  }
  return { gpu: read('GPU'), total: read('Total') };
}

export function loadArgs(key, context, offload) {
  return [
    'load',
    key,
    '--context-length',
    String(context),
    '--parallel',
    '1',
    ...(offload === 'auto' ? [] : ['--gpu', offload]),
  ];
}

export async function plan(host, model, context, run = lms) {
  const limits = budget(host);
  if (model.maxContext && context > model.maxContext) return [];
  const choices =
    host.unified || model.format?.toLowerCase() === 'mlx'
      ? ['auto']
      : ['max', '0.9', '0.85', '0.8', '0.75', '0.65', '0.5'];
  const estimates = [];
  // A fit ends the search. Avoid launching competing model estimates.
  async function estimate(index) {
    const offload = choices[index];
    const output = await quiet(() => run([...loadArgs(model.key, context, offload), '--estimate-only']));
    const { gpu, total } = parseEstimate(output || '');
    const fits =
      total > 0 &&
      (host.unified
        ? total <= limits.total
        : gpu > 0 && limits.gpu != null && gpu <= limits.gpu && total - gpu <= limits.total);
    estimates.push({ context, offload, gpu, total, fits });
    if (!fits && total && limits.gpu && index + 1 < choices.length) return estimate(index + 1);
  }
  await estimate(0);
  return estimates;
}
