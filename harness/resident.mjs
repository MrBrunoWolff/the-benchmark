// Only the bundled, synchronous fixtures may share a JS realm. A unique module
// URL per job forces Bun to evaluate the checks and the solution again.
export function inlineChecks(source) {
  const spawn = /^const result = spawnSync\(process.execPath, \['\.\/tests\/checks\.mjs'\], .*;$/m;
  if (!spawn.test(source)) throw Error('Unsupported bundled verifier');
  return source.replace("import { spawnSync } from 'node:child_process';", '').replace(
    spawn,
    `
const result = {stdout: '', status: 0};
const log = console.log;
try {
  console.log = (...args) => { result.stdout += args.join(' ') + '\\n'; };
  await import('./checks.mjs');
  result.status = process.exitCode ?? 0;
} finally {
  console.log = log;
  process.exitCode = 0;
}`,
  );
}

// Started outside the trial's process group, inside the private offline guest.
// The pipe and runtime disappear when the session exits. A failed request
// retires the session. Never start this for supplied artifacts or model output.
export const serve = `set -eu
cd /tmp
mkfifo bench-in
cat > bench.mjs <<'JS'
import fs from 'node:fs';
fs.writeFileSync('/tmp/bench-version', Bun.version + '\\n');
for (;;) {
  const path = fs.readFileSync('/tmp/bench-in', 'utf8').trim();
  if (!path.startsWith('/tmp/trial.') || path.includes('..')) throw Error('Invalid trial');
  const job = path.split('/').slice(0,3).join('/');
  const home = job + '/home';
  Object.assign(process.env, {HOME:home,TMPDIR:job+'/tmp',XDG_CONFIG_HOME:home+'/.config',XDG_CACHE_HOME:home+'/.cache'});
  process.chdir(path);
  try {
    await import(path+'/tests/verify.mjs');
    process.chdir('/tmp');
    fs.writeFileSync(path+'/ready', 'ok');
  } catch (error) {
    fs.writeFileSync(path+'/failed', String(error));
    process.exit(1);
  }
}
JS
setsid bun /tmp/bench.mjs </dev/null >/dev/null 2>&1 &
echo $! >/tmp/bench-pid
timeout 30 sh -ec 'until test -s /tmp/bench-version; do kill -0 "$(cat /tmp/bench-pid)"; sleep 0.05; done'
`;

export const verify = `if test -n "\${BENCH_PIPE:-}"; then
  timeout 30 sh -ec '
    echo "$PWD" > "$BENCH_PIPE"
    until test -f ready; do
      if test -f failed; then cat failed >&2; exit 2; fi
      kill -0 "$(cat /tmp/bench-pid)"
      sleep 0.01
    done'
else
  bun tests/verify.mjs >verifier.log 2>&1 || { tail -c 350 verifier.log >&2; exit 2; }
fi`;
