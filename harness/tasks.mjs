import { parseArgs } from 'node:util';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { localEndpoint } from '../studio/lib/endpoint.mjs';
import { payload, prepare, tasks, trial } from './portable.mjs';

const help = `Usage: the-benchmark tasks [--backend docker|capsula|both] [--runs 1..10]
  --reuse-capsula    One offline VM, fresh workspace per trusted fixture
  --reuse-runtime    Keep Bun resident with --reuse-capsula (trusted fixtures only)
  --tasks LIST       Comma-separated local-v1 IDs (default all)
  --model MODEL      Generate one file per task from a local chat API
  --url URL          Local endpoint for --model (default http://localhost:11434)
  --artifacts DIR    Grade DIR/<task-id>/<output-file> instead
  --starter          Grade the unmodified starter files as a negative control
  --out FILE         Write a new JSON report
  --json             Print JSON instead of the comparison table
Default: Docker and the bundled reference solutions. By default each trial uses a fresh
guest. Capsula needs Node 24+ and CAPSULA_BIN set to its CLI executable.
This compares single-file task grading, separate from Studio's Pi/Harbor loop.`;

export function options(args) {
  const string = { type: 'string' },
    flag = { type: 'boolean' };
  const { values: v } = parseArgs({
    args,
    options: {
      backend: string,
      'reuse-capsula': flag,
      'reuse-runtime': flag,
      runs: string,
      tasks: string,
      model: string,
      url: string,
      artifacts: string,
      starter: flag,
      json: flag,
      out: string,
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (v.help) return v;
  if (v['reuse-runtime'] && !v['reuse-capsula']) throw Error('--reuse-runtime requires --reuse-capsula');
  if (v['reuse-capsula'] && (!['capsula', 'both'].includes(v.backend) || v.model || v.artifacts))
    throw Error('--reuse-capsula requires --backend capsula or both and bundled fixtures');
  v.backend ??= 'docker';
  if (!['docker', 'capsula', 'both'].includes(v.backend)) throw Error('Choose docker, capsula or both');
  if (!/^([1-9]|10)$/.test(v.runs ?? '1')) throw Error('Choose 1 to 10 runs');
  v.runs = Number(v.runs ?? 1);
  v.tasks = v.tasks?.split(',') ?? tasks;
  if (v.tasks.some((id) => !tasks.includes(id)) || new Set(v.tasks).size !== v.tasks.length)
    throw Error('Choose distinct IDs from ' + tasks.join(', '));
  if ([v.model, v.artifacts, v.starter].filter(Boolean).length > 1 || v.model === '' || v.artifacts === '')
    throw Error('Choose one input source');
  if (v.out !== undefined && (!v.out || existsSync(v.out))) throw Error('Choose a new file for --out');
  if (v.url && !v.model) throw Error('--url requires --model');
  if (v.model) v.url = localEndpoint(v.url ?? 'http://localhost:11434');
  return v;
}

async function candidate(task, config) {
  if (config.starter) return task.environment[task.output] ?? '';
  if (config.artifacts) return readFileSync(join(config.artifacts, task.id, task.output), 'utf8');
  if (!config.model) return task.reference;
  const prompt = [
    task.instruction,
    ...Object.entries(task.environment).map(([name, data]) => name + '\n' + data),
    'Return only the entire contents of ' + task.output + ' without Markdown or commentary.',
  ].join('\n\n');
  const response = await fetch(config.url + '/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(180000),
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!response.ok) throw Error('Model HTTP ' + response.status);
  const text = (await response.json()).choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw Error('Missing model output');
  return text.trim().replace(/^```[^\n]*\n([\s\S]*?)\n```$/, '$1');
}

function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

export function compare(rows, backends) {
  const summaries = backends.map((backend) => {
    const trials = rows.filter((r) => r.backend === backend);
    const valid = trials.filter((r) => !r.error);
    return {
      backend,
      attempts: trials.length,
      errors: trials.length - valid.length,
      passed: valid.filter((r) => r.reward === 1).length,
      medianWallMs: median(valid.map((r) => r.wallMs)),
      medianGuestVerifyMs: median(valid.map((r) => r.guestVerifyMs).filter(Number.isFinite)),
    };
  });
  const result = { summaries };
  if (backends.length === 2 && summaries.every((s) => s.attempts > 0) && !rows.some((r) => r.error)) {
    result.sameRuntime = rows.every((r) => r.bun === rows[0].bun);
    result.sameChecks = rows.every((r) => JSON.stringify(r.checks) === JSON.stringify(rows[0].checks));
    const [docker, capsula] = summaries;
    result.extraMs = capsula.medianWallMs - docker.medianWallMs;
    result.ratio = docker.medianWallMs > 0 ? capsula.medianWallMs / docker.medianWallMs : null;
  }
  return result;
}

export async function runTasks(args) {
  const config = options(args);
  if (config.help) return console.log(help);
  const backends = config.backend === 'both' ? ['docker', 'capsula'] : [config.backend];
  const source = config.model
    ? 'model'
    : config.artifacts
      ? 'artifacts'
      : config.starter
        ? 'starter'
        : 'reference';
  const result = {
    schema: 'the-benchmark/portable-v1',
    suite: 'local-v1',
    createdAt: new Date().toISOString(),
    source,
    model: config.model,
    backends,
    runs: config.runs,
    tasks: [],
  };
  // Generate once, before any timed trial. Every guest receives identical bytes.
  const prepared = [];
  for (const id of config.tasks) {
    const task = prepare(id);
    const start = performance.now();
    const work = payload(task, await candidate(task, config), config['reuse-runtime']);
    const { scriptHash, answerHash, verifierHash } = work;
    const entry = {
      id,
      scriptHash,
      answerHash,
      verifierHash,
      prepareMs: Math.round(performance.now() - start),
      trials: [],
    };
    result.tasks.push(entry);
    prepared.push({ entry, work });
  }
  result.probe = { id: 'bun-version', trials: [] };
  const cases = [{ entry: result.probe }, ...prepared];
  let session;
  if (config['reuse-capsula']) {
    const { startCapsula } = await import('./capsula-session.mjs');
    const start = performance.now();
    session = await startCapsula(config['reuse-runtime']);
    result.capsulaSession = {
      resident: !!config['reuse-runtime'],
      startupMs: Math.round(performance.now() - start),
    };
    console.error('Capsula startup', result.capsulaSession.startupMs + ' ms');
  }
  try {
    for (let run = 1; run <= config.runs; run++) {
      for (const { entry, work } of cases) {
        for (const backend of run % 2 ? backends : [...backends].reverse()) {
          const reused = session && backend === 'capsula';
          const row = await trial(
            backend,
            work,
            run,
            reused ? (_, script) => session.run(script) : undefined,
          );
          entry.trials.push(row);
          console.error(
            entry.id,
            run,
            backend,
            row.wallMs + ' ms',
            row.error ?? (work ? (row.reward ? 'pass' : 'fail') : row.bun),
          );
        }
      }
    }
  } finally {
    if (session) {
      const start = performance.now();
      await session.close();
      result.capsulaSession.shutdownMs = Math.round(performance.now() - start);
      const rows = cases.flatMap(({ entry }) => entry.trials.filter((t) => t.backend === 'capsula'));
      result.capsulaSession.totalMs =
        result.capsulaSession.startupMs +
        result.capsulaSession.shutdownMs +
        rows.reduce((total, t) => total + t.wallMs, 0);
    }
  }
  for (const { entry } of cases) entry.comparison = compare(entry.trials, backends);
  const json = JSON.stringify(result, null, 2);
  if (config.out) writeFileSync(config.out, json + '\n', { flag: 'wx', mode: 0o600 });
  if (config.json) console.log(json);
  else {
    console.log(
      'local-v1 · ' +
        source +
        ' · median elapsed ms' +
        (session ? ' · shared Capsula VM, fresh workspaces' : ' per fresh guest'),
    );
    if (cases.some(({ entry }) => entry.comparison.sameRuntime === false))
      console.error('Guest Bun versions differ. Check the JSON trials before interpreting ratios.');
    if (result.capsulaSession?.resident)
      console.log('Resident Bun in Capsula · inline checks on both backends');
    console.table(
      cases.flatMap(({ entry }) =>
        entry.comparison.summaries.map((summary) => ({
          task: entry.id,
          ...summary,
          passed: entry === result.probe ? '-' : summary.passed + '/' + summary.attempts,
          sameChecks: entry === result.probe ? '-' : (entry.comparison.sameChecks ?? '-'),
          vsDocker:
            summary.backend === 'capsula' && entry.comparison.ratio
              ? entry.comparison.ratio.toFixed(2) + 'x'
              : '-',
        })),
      ),
    );
  }
  if (cases.some(({ entry }) => entry.trials.some((t) => t.error))) process.exitCode = 2;
  else if (result.tasks.some((task) => task.trials.some((t) => !t.reward))) process.exitCode = 1;
}
