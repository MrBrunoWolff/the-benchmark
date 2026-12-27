// Fresh, network-disabled guests by default. Only the host invokes the CLI.
// Never interpret a candidate as a shell command or mount the host workspace.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineChecks, verify } from './resident.mjs';
import { parseCheckReport } from '../studio/lib/checks.mjs';

const root = fileURLToPath(new URL('../tasks/local-v1/', import.meta.url));
const files = {
  'money-split': ['split.mjs'],
  'csv-parser': ['csv.mjs'],
  'ticket-triage': ['triage.json', 'tickets.json', 'policy.md'],
};
const digest = (data) => createHash('sha256').update(data).digest('hex');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
export const tasks = JSON.parse(read('suite.json')).tasks.map((t) => t.id);
const image = 'oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8';
const probe = 'set -eu\nbun --version\n';

export function prepare(id) {
  if (!tasks.includes(id)) throw Error('Unknown local-v1 task: ' + id);
  const [output, ...inputs] = files[id];
  const environment = Object.fromEntries(
    (inputs.length ? inputs : [output]).map((name) => [name, read(id, 'environment', name)]),
  );
  const solution = read(id, 'solution/solve.sh')
    .split("'REFERENCE_SOLUTION'\n")[1]
    ?.split('\nREFERENCE_SOLUTION')[0];
  if (!solution) throw Error('Unsupported task layout: ' + id);
  return { id, output, environment, instruction: read(id, 'instruction.md'), reference: solution + '\n' };
}

// Capsula cannot write to /app, /tests or /logs. Relocate those paths identically
// in both guests and keep the original checks, parent verifier and reward logic.
export function payload(task, answer, resident = false) {
  const put = (path, data) =>
    'base64 -d > ' + path + " <<'DATA'\n" + Buffer.from(data).toString('base64') + '\nDATA\n';
  const tests = {
    'checks.mjs': read(task.id, 'tests/checks.mjs')
      .replaceAll("from '/app/", "from '../app/")
      .replaceAll("readFileSync('/app/", "readFileSync('./app/"),
    'check-runner.mjs': read(task.id, 'tests/check-runner.mjs'),
    'verify.mjs': read(task.id, 'tests/verify.mjs')
      .replaceAll("'/tests/", "'./tests/")
      .replaceAll("'/logs/", "'./logs/"),
  };
  if (resident) tests['verify.mjs'] = inlineChecks(tests['verify.mjs']);
  const hash = createHash('sha256');
  const version = resident
    ? 'set -eu\nif test -p /tmp/bench-in; then cat /tmp/bench-version; else bun --version; fi\n'
    : probe;
  let script = version + 'cd "$(mktemp -d)"\nmkdir app tests logs logs/verifier\n';
  for (const [name, data] of Object.entries(tests)) {
    hash.update(name).update(data);
    script += put('tests/' + name, data);
  }
  for (const [name, data] of Object.entries({ ...task.environment, [task.output]: answer }))
    script += put('app/' + name, data);
  script += `read start rest </proc/uptime
${resident ? verify : 'bun tests/verify.mjs >verifier.log 2>&1 || { tail -c 350 verifier.log >&2; exit 2; }'}
read finish rest </proc/uptime
echo "$start $finish $(cat logs/verifier/reward.txt)"
cat logs/verifier/check-results.json
`;
  if (Buffer.byteLength(script) > 32768)
    throw Error('Guest script exceeds Capsula’s 32 KiB limit for ' + task.id);
  return { script, verifierHash: hash.digest('hex'), answerHash: digest(answer), scriptHash: digest(script) };
}

export function decode(stdout, verifierHash) {
  const [bun, timing, ...lines] = stdout.trim().split('\n');
  if (!/^\d+\.\d+\.\d+$/.test(bun)) throw Error('Guest did not report a Bun version');
  if (!verifierHash) return { bun };
  if (!/^\d+\.\d+ \d+\.\d+ [01]$/.test(timing)) throw Error('Missing verifier timing or reward');
  const [start, end, reward] = timing.split(' ').map(Number);
  const report = parseCheckReport(JSON.parse(lines.join('\n')));
  if (
    !report ||
    report.verifierHash !== verifierHash ||
    end < start ||
    Boolean(reward) !== report.checks.every((c) => c.status === 'passed')
  )
    throw Error('Invalid verifier report');
  return {
    bun,
    guestVerifyMs: Math.round((end - start) * 1000),
    reward,
    checks: report.checks.map(({ id, status }) => ({ id, status })),
  };
}

function invoke(backend, script) {
  const env = { ...process.env };
  delete env.AI_OS_URL; // Always use the local guest.
  const name = 'benchmark-' + randomUUID();
  const capsula = backend === 'capsula';
  const command = capsula ? env.CAPSULA_BIN : 'docker';
  if (!command) throw Error('Set CAPSULA_BIN to the installed Capsula CLI executable');
  const args = capsula
    ? ['run', '--tools', 'bun', '--timeout', '90', '--json']
    : [
        'run',
        '--name',
        name,
        '--rm',
        '-i',
        '--network',
        'none',
        '--read-only',
        '--tmpfs',
        '/tmp:rw,nosuid,nodev,size=64m',
        '--user',
        '1000:1000',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--pids-limit',
        '64',
        '--cpus',
        '2',
        '--memory',
        '1g',
        '--entrypoint',
        'sh',
        image,
        '-s',
      ];
  const result = spawnSync(command, args, {
    input: script,
    encoding: 'utf8',
    timeout: 210000,
    killSignal: 'SIGKILL',
    env,
    maxBuffer: 1024 * 1024,
  });
  if (result.error && !capsula && result.pid) spawnSync('docker', ['rm', '-f', name], { timeout: 10000 });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(
      result.stderr.trim().slice(-400) || 'Guest exited without a report (exit ' + result.status + ')',
    );
  if (!capsula) return result.stdout;
  const data = JSON.parse(result.stdout);
  if (data.exitCode !== 0 || data.truncated !== false || typeof data.stdout !== 'string')
    throw Error('Failed or truncated Capsula response');
  return data.stdout;
}

export async function trial(backend, work, run, execute = invoke) {
  const base = { backend, run };
  const started = performance.now();
  try {
    const stdout = await execute(backend, work?.script ?? probe);
    const wallMs = Math.round(performance.now() - started);
    return { ...base, wallMs, ...decode(stdout, work?.verifierHash) };
  } catch (error) {
    return { ...base, wallMs: Math.round(performance.now() - started), error: error.message };
  }
}
