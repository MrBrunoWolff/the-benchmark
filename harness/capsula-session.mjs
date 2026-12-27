// One private local launcher per benchmark. Never attach to an existing user pod.
import { serve } from './resident.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

function address(child) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Capsula startup timed out')), 120000);
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      const match = line.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\//);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
    const fail = () => {
      clearTimeout(timer);
      reject(Error('Capsula launcher failed. Check CAPSULA_BIN and Node 24+.'));
    };
    child.once('error', fail);
    child.once('exit', fail);
  });
}

function consoleClient(socket) {
  let buffer = '',
    pending,
    closed = false;
  const fail = () => {
    closed = true;
    pending?.reject(Error('Capsula disconnected'));
  };
  socket.onclose = socket.onerror = fail;
  socket.onmessage = ({ data }) => {
    let text;
    try {
      ({ text } = JSON.parse(data));
    } catch {
      fail();
      return;
    }
    if (!text || !pending) return;
    buffer = (buffer + text).slice(-65536);
    const match = buffer.match(pending.pattern);
    if (match) pending.resolve(match);
  };
  async function exchange(command, pattern, ms = 30000) {
    if (closed) throw Error('Capsula disconnected');
    let timer;
    buffer = '';
    try {
      return await new Promise((resolve, reject) => {
        pending = { resolve, reject, pattern };
        timer = setTimeout(() => reject(Error('Capsula session timed out')), ms);
        socket.send(JSON.stringify(command));
      });
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  }
  return {
    ready: () => exchange({ id: 1, automation: true, offline: true }, /AGENT_READY/, 90000),
    async run(script) {
      const data = Buffer.from(script).toString('base64');
      for (let i = 0; i < data.length; i += 1024)
        await exchange({ input: 'data ' + data.slice(i, i + 1024) + '\n' }, /NEXT/);
      const [, code, a, out, b, err] = await exchange(
        { input: 'run\n' },
        /RESULT (\d+) (\d+):(\S*) (\d+):(\S*) END/,
        90000,
      );
      if (+a > 16384 || +b > 16384) throw Error('Capsula truncated the result');
      const stdout = Buffer.from(out, 'base64'),
        stderr = Buffer.from(err, 'base64');
      if (stdout.length !== +a || stderr.length !== +b) throw Error('Incomplete Capsula result');
      if (+code) throw Error('Capsula job exited ' + code + ' ' + stderr.toString().slice(-300));
      return stdout.toString();
    },
  };
}

// Trusted fixtures only. This isolates paths and ordinary background jobs,
// not a hostile program that deliberately escapes the working directory.
function isolated(script, fixture) {
  const stage = fixture?.cached
    ? ''
    : `cat > ${fixture?.path ?? 'trial.sh'} <<'__BENCHMARK_END__'
${script}
__BENCHMARK_END__`;

  return `set -eu
job=$(mktemp -d /tmp/trial.XXXXXX)
trap 'rm -rf "$job"' EXIT
cd "$job"
mkdir home tmp work
export HOME="$job/home" TMPDIR="$job/tmp" XDG_CONFIG_HOME="$job/home/.config" XDG_CACHE_HOME="$job/home/.cache"
${stage}
cd work
${fixture ? 'export BENCH_PIPE=/tmp/bench-in' : ''}
setsid sh ${fixture?.path ?? '../trial.sh'} </dev/null &
pid=$!
status=0
wait "$pid" || status=$?
kill -KILL -- "-$pid" 2>/dev/null || true
cd /
rm -rf "$job"
trap - EXIT
exit "$status"
`;
}

export async function startCapsula(resident = false) {
  const bin = process.env.CAPSULA_BIN;
  if (!bin || typeof WebSocket === 'undefined') throw Error('Set CAPSULA_BIN and use Node 24+ for VM reuse');
  const dir = mkdtempSync(join(tmpdir(), 'benchmark-session-'));
  const child = spawn(bin, ['--ui'], {
    env: { ...process.env, XDG_RUNTIME_DIR: dir, AI_OS_URL: '' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const terminate = () => child.kill();
  process.once('exit', terminate);
  let socket;
  async function close() {
    process.off('exit', terminate);
    socket?.close();
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit');
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
      terminate();
      try {
        await done;
      } finally {
        clearTimeout(timer);
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
  try {
    const url = await address(child);
    socket = new WebSocket(url.replace('http:', 'ws:') + 'console');
    await once(socket, 'open', { signal: AbortSignal.timeout(10000) });
    const client = consoleClient(socket);
    await client.ready();
    await client.run('setup bun');
    if (resident) await client.run(serve);
    // Reuse only the exact bundled fixture script across jobs. Outputs,
    // test modules, and working directories still get fresh paths.
    const scripts = new Map();
    let failed = false;
    return {
      async run(script) {
        if (failed) throw Error('Capsula session discarded after a failed job');
        try {
          if (!resident) return await client.run(isolated(script));
          const cached = scripts.has(script);
          const path = scripts.get(script) ?? '/tmp/fixture-' + scripts.size;
          const output = await client.run(isolated(script, { path, cached }));
          scripts.set(script, path);
          return output;
        } catch (error) {
          failed = true;
          socket.close();
          throw error;
        }
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
