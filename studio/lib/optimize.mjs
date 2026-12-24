import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { inspect, lms, loadArgs, plan } from './machine.mjs';

const probes = [
  [
    'split',
    'Split 101 cents between three people. Earlier people get the extra cents. Return only a JSON array of integers.',
    [34, 34, 33],
  ],
  [
    'trace',
    'What does [3,1,4,2].filter(x=>x%2===0).map(x=>x*3) return in JavaScript? Return only a JSON array.',
    [12, 6],
  ],
  [
    'lookup',
    'Find the value of route_247. Return only JSON {"value":number}.\n' +
      Array.from({ length: 500 }, (_, i) => 'route_' + i + '=' + ((i * 37 + 13) % 997)).join('\n'),
    { value: (247 * 37 + 13) % 997 },
  ],
];

export function rank(rows) {
  // Require every check to pass. An empty or truncated reply never wins.
  return (
    rows
      .filter(
        (row) => !row.error && row.samples?.length === probes.length && row.samples.every((s) => s.pass),
      )
      .sort((a, b) => a.elapsedMs - b.elapsedMs || a.context - b.context)[0] ?? null
  );
}

async function request(base, path, body) {
  const r = await fetch(base + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    ...(body && {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!r.ok) throw Error('LM Studio HTTP ' + r.status);
  return r.json();
}

export async function probe(base, id, reasoning, ask = request) {
  const samples = [];
  // Each sample measures latency on the same model in isolation.
  async function sample(index) {
    const [task, prompt, expected] = probes[index];
    const start = performance.now();
    try {
      const data = await ask(base, '/v1/chat/completions', {
        model: id,
        temperature: 0,
        max_tokens: 512,
        ...(reasoning !== 'default' && { reasoning_effort: reasoning }),
        messages: [{ role: 'user', content: prompt }],
      });
      const choice = data.choices?.[0];
      let answer;
      try {
        answer = JSON.parse(choice?.message?.content);
      } catch {}
      samples.push({
        task,
        ms: Math.round(performance.now() - start),
        pass: choice?.finish_reason === 'stop' && isDeepStrictEqual(answer, expected),
        stop: choice?.finish_reason,
        input: data.usage?.prompt_tokens,
        output: data.usage?.completion_tokens,
        thinking: data.usage?.completion_tokens_details?.reasoning_tokens,
      });
    } catch (error) {
      samples.push({ task, ms: Math.round(performance.now() - start), pass: false, error: error.message });
      if (error.name === 'TimeoutError') return;
    }
    if (index + 1 < probes.length) return sample(index + 1);
  }
  await sample(0);
  return samples;
}

export async function measure(port, model, candidate, run = lms, ask = request, effort = 'auto') {
  const base = 'http://127.0.0.1:' + port;
  const id = 'benchmark-' + randomUUID();
  const state = async () => JSON.parse(await run(['ps', '--json']));
  if ((await state()).length)
    throw Error('Unload existing LM Studio instances before measuring. No models were replaced.');
  const start = performance.now();
  try {
    await run(
      [...loadArgs(model.key, candidate.context, candidate.offload), '--identifier', id, '--ttl', '300'],
      180000,
    );
    const loadMs = Math.round(performance.now() - start);
    const info = (await ask(base, '/api/v1/models')).models.find((m) => m.key === model.key);
    const instance = info?.loaded_instances?.find((m) => m.id === id);
    if (info?.selected_variant && model.variant && info.selected_variant !== model.variant)
      throw Error('Loaded variant differs from the selected model.');
    if (instance?.config?.context_length !== candidate.context || instance.config.parallel !== 1)
      throw Error('Could not confirm the requested instance, context and parallelism.');
    const levels = info.capabilities?.reasoning?.allowed_options ?? [];
    const reasoning =
      effort !== 'auto'
        ? effort
        : levels.includes('low')
          ? 'low'
          : levels.includes('off')
            ? 'none'
            : 'default';
    const samples = await probe(base, id, reasoning, ask);
    return {
      ...candidate,
      engine: instance.engine,
      flashAttention: instance.config.flash_attention,
      loadMs,
      reasoning,
      samples,
      elapsedMs: samples.reduce((n, s) => n + s.ms, 0),
    };
  } finally {
    if ((await state()).some((m) => m.identifier === id)) await run(['unload', id], 60000);
  }
}

export async function optimize({
  key,
  live = false,
  effort = 'auto',
  contexts = [16384, 32768],
  progress = () => {},
  signal,
} = {}) {
  const host = await inspect();
  if (!host.available)
    throw Error('LM Studio CLI unavailable. Install lms or set LMS_BIN to its executable.');
  const models = host.models.filter((m) => !key || m.key === key);
  if (!models.length) throw Error('No matching local chat models found.');
  if (live && !host.port) throw Error('Start the LM Studio local server before measuring.');
  const report = {
    suite: 'local-calibration-v1',
    createdAt: new Date().toISOString(),
    hardware: host.hardware,
    live,
    results: [],
  };
  async function evaluateModel(model) {
    const result = { model, estimates: [], trials: [], best: null };
    report.results.push(result);
    async function evaluateContext(context) {
      signal?.throwIfAborted();
      progress(model.key + ' · ' + context + ' tokens', report);
      const estimates = await plan(host.hardware, model, context);
      result.estimates.push(...estimates);
      const fit = estimates.find((e) => e.fits);
      if (fit && live) {
        signal?.throwIfAborted();
        try {
          result.trials.push(await measure(host.port, model, fit, lms, request, effort));
        } catch (error) {
          if (/Unload existing/.test(error.message)) throw error;
          result.trials.push({ ...fit, error: error.code ? 'Model load or cleanup failed' : error.message });
        }
        result.best = rank(result.trials);
        progress(JSON.stringify(result.trials.at(-1)), report);
      }
    }
    // Live trials share one model server. Finish unloading before the next trial.
    await contexts.reduce((previous, context) => previous.then(() => evaluateContext(context)), Promise.resolve());
  }
  await models.reduce((previous, model) => previous.then(() => evaluateModel(model)), Promise.resolve());
  return report;
}
