import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowsHardware, inventory, plan, parseEstimate, budget } from '../lib/machine.mjs';
import { probe, measure, rank } from '../lib/optimize.mjs';
import { reportRows, loadCommand, configurations } from '../lib/profile.mjs';

const G = 2 ** 30;
const host = { platform: 'WSL2', hostMemoryBytes: 64 * G, gpuBytes: 20 * G };
const model = { key: 'vendor/new-model', maxContext: 32768 };
const fit = { context: 16384, offload: 'max', fits: true };

test('WSL uses the discrete adapter and host RAM, not a remote display or WSL limit', () => {
  assert.deepEqual(
    windowsHardware({
      ram: 64 * G,
      gpus: [
        { name: 'Remote', bytes: null },
        { name: 'Radeon', bytes: 20 * G },
      ],
    }),
    { hostMemoryBytes: 64 * G, gpuBytes: 20 * G, gpu: 'Radeon', unified: false },
  );
  assert.equal(budget(host).gpu, 18.5);
});

test('inventory accepts future models and excludes embeddings, cloud IDs, paths and option flags', () => {
  const rows = inventory([
    { type: 'llm', modelKey: model.key, path: '/private/path' },
    { type: 'vlm', modelKey: 'vision-32b' },
    { type: 'embedding', modelKey: 'embed' },
    { type: 'llm', modelKey: 'remote:cloud' },
    { type: 'llm', modelKey: '--help' },
  ]);
  assert.deepEqual(
    rows.map((m) => m.key),
    [model.key, 'vision-32b'],
  );
  assert.ok(!JSON.stringify(rows).includes('/private'));
});

test('estimates respect maximum window and reduce offload only as needed', async () => {
  assert.equal(parseEstimate('Estimated GPU Memory:  512 MiB').gpu, 0.5);
  const choices = await plan(host, model, 16384, async (args) => {
    assert.ok(args.includes('--estimate-only'));
    return (
      'Estimated GPU Memory: ' + (args.includes('max') ? 21 : 17) + ' GiB\nEstimated Total Memory: 23 GiB'
    );
  });
  assert.deepEqual(
    choices.map((c) => c.fits),
    [false, true],
  );
  assert.deepEqual(await plan(host, model, 65536), []);
  assert.equal((await plan(host, model, 8192, async () => ''))[0].fits, false);
});

test('Apple silicon reserves unified memory once and avoids GGUF-only offload switches', async () => {
  const unified = { hostMemoryBytes: 32 * G, unified: true };
  for (const value of [20, 30]) {
    const [choice] = await plan(unified, model, 16384, async (args) => {
      assert.ok(!args.includes('--gpu'));
      return 'Estimated Total Memory: ' + value + ' GiB';
    });
    assert.equal(choice.fits, value === 20);
  }
});

test('truncated, wrong, failed and missing replies cannot win by speed', async () => {
  const samples = await probe('local', 'id', 'low', async (_, path, body) => {
    assert.equal(body.reasoning_effort, 'low');
    if (body.messages[0].content.includes('route_')) throw Error('unavailable');
    return { choices: [{ finish_reason: 'length', message: { content: '[34,34,33]' } }] };
  });
  assert.deepEqual(
    samples.map((s) => s.pass),
    [false, false, false],
  );
  const valid = { samples: [{ pass: true }, { pass: true }, { pass: true }], elapsedMs: 25 };
  assert.equal(rank([{ samples, elapsedMs: 1 }, { samples: [] }]), null);
  assert.equal(rank([{ samples, elapsedMs: 1 }, valid, { ...valid, elapsedMs: 50 }]), valid);
});

test('measurement preserves existing instances and cleans up only its own on error', async () => {
  const calls = [];
  let id = 'user-instance';
  const run = async (args) => {
    calls.push(args[0]);
    if (args[0] === 'ps') return JSON.stringify(id ? [{ identifier: id }] : []);
    if (args[0] === 'load') id = args[args.indexOf('--identifier') + 1];
    if (args[0] === 'unload') assert.equal(args[1], id);
  };
  await assert.rejects(measure(1234, model, fit, run), /Unload existing/);
  assert.deepEqual(calls, ['ps']);
  id = null;
  await assert.rejects(
    measure(1234, model, fit, run, async () => ({ models: [] })),
    /confirm/,
  );
  assert.deepEqual(calls.slice(1), ['ps', 'load', 'ps', 'unload']);
});

test('cross-machine reports keep configuration and refuse other suites', () => {
  const report = {
    suite: 'local-calibration-v1',
    live: true,
    createdAt: '2026-12-20',
    hardware: host,
    results: [{ model, trials: [{ ...fit, samples: [{ pass: true }] }] }],
  };
  assert.equal(reportRows(report)[0].passed, 1);
  assert.throws(() => reportRows({ ...report, suite: 'unknown' }));
  assert.equal(
    loadCommand({ model, best: fit }),
    'lms load vendor/new-model --context-length 16384 --parallel 1 --gpu max',
  );
});

test('comparison keeps machines separate and does not cherry-pick a passing retry', () => {
  const samples = ['split', 'trace', 'lookup'].map((task) => ({ task, pass: true }));
  const make = (gpu, ms, pass = true) => ({
    hardware: { ...host, gpu },
    results: [{ model, trials: [{ ...fit, elapsedMs: ms, samples: pass ? samples : [] }] }],
  });
  const groups = configurations([make('Mac', 20), make('Mac', 10), make('AMD', 1), make('AMD', 4, false)]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].median, 15);
  assert.equal(groups[1].qualified, false);
  assert.equal(groups[1].attempts, 2);
});

test('live measurement uses the verified instance, prefers low and rejects a wrong variant', async () => {
  let id,
    occupied = false;
  const run = async (args) => {
    if (args[0] === 'ps') return JSON.stringify(occupied ? [{ identifier: id }] : []);
    if (args[0] === 'load') {
      id = args[args.indexOf('--identifier') + 1];
      occupied = true;
    }
    if (args[0] === 'unload') {
      assert.equal(args[1], id);
      occupied = false;
    }
  };
  let count = 0;
  const ask = async (base, path, body) => {
    assert.equal(base, 'http://127.0.0.1:1234');
    if (path === '/api/v1/models')
      return {
        models: [
          {
            key: model.key,
            selected_variant: 'variant',
            capabilities: { reasoning: { allowed_options: ['off', 'low'] } },
            loaded_instances: [{ id, config: { context_length: 16384, parallel: 1 } }],
          },
        ],
      };
    assert.equal(body.model, id);
    assert.equal(body.reasoning_effort, 'low');
    const answers = [[34, 34, 33], [12, 6], { value: (247 * 37 + 13) % 997 }];
    return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answers[count++]) } }] };
  };
  const result = await measure(1234, model, fit, run, ask);
  assert.equal(rank([result]), result);
  await assert.rejects(measure(1234, { ...model, variant: 'different' }, fit, run, ask), /variant/);
  assert.equal(occupied, false);
});
