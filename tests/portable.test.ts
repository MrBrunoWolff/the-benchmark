import { expect, test } from 'bun:test';
import { compare, options } from '../harness/tasks.mjs';
import { decode, payload, prepare, tasks, trial } from '../harness/portable.mjs';

test('the portable CLI defaults to Docker and refuses unknown or conflicting options', () => {
  expect(options([]).backend).toBe('docker');
  expect(options(['--backend', 'capsula']).tasks).toEqual(tasks);
  for (const args of [
    ['--backend', 'other'],
    ['--runs', '0'],
    ['--tasks', '../'],
    ['--tasks', 'csv-parser,csv-parser'],
    ['--model', 'test', '--starter'],
    ['--url', 'https://remote.example', '--model', 'test'],
  ]) {
    expect(() => options(args)).toThrow();
  }
});

test('all bundled workloads fit the guest and use identical scripts across backends', async () => {
  for (const id of tasks) {
    const task = prepare(id);
    const work = payload(task, task.reference);
    expect(work.script.length).toBeLessThanOrEqual(32768);
    const seen: string[] = [];
    for (const backend of ['docker', 'capsula']) {
      const result = await trial(backend, work, 1, (_name: string, input: string) => {
        seen.push(input);
        throw Error('offline');
      });
      expect(result.error).toBe('offline');
      expect(result).not.toHaveProperty('reward');
    }
    expect(seen).toEqual([work.script, work.script]);
    expect(payload(task, '$(echo bad)').script).not.toContain('$(echo bad)');
    expect(() => payload(task, 'a'.repeat(33000))).toThrow();
  }
});

test('check reports must be complete and consistent with the verifier and reward', () => {
  const hash = 'f'.repeat(64);
  const data = JSON.stringify({
    schemaVersion: 1,
    complete: true,
    verifierHash: hash,
    checks: [{ id: 'test', label: 'example', status: 'failed' }],
  });
  const text = '1.5.0\n10.01 10.20 0\n' + data;
  expect(decode(text, hash)).toMatchObject({ reward: 0, guestVerifyMs: 190 });
  expect(() => decode(text.slice(0, -1), hash)).toThrow();
  expect(() => decode(text, 'a'.repeat(64))).toThrow();
  expect(() => decode(text.replace('10.20 0', '10.20 1'), hash)).toThrow();
});

test('timing medians exclude errors and incomplete pairs have no speed ratio', () => {
  const docker = { backend: 'docker', wallMs: 10, reward: 1, checks: [{ id: 'a', status: 'passed' }] };
  const capsula = { ...docker, backend: 'capsula', wallMs: 100 };
  const backends = ['docker', 'capsula'];
  const rows = [docker, capsula, { ...docker, wallMs: 30 }, { ...capsula, wallMs: 300 }];
  expect(compare(rows, backends)).toMatchObject({ ratio: 10, extraMs: 180, sameChecks: true });
  expect(compare([docker, { ...capsula, checks: [] }], backends).sameChecks).toBe(false);
  const missing = compare([...rows, { backend: 'capsula', error: 'timeout', wallMs: 9000 }], backends);
  expect(missing).not.toHaveProperty('ratio');
  expect(missing.summaries[1]).toMatchObject({ medianWallMs: 200, errors: 1, attempts: 3 });
});

test('VM reuse is opt-in and restricted to trusted fixtures', () => {
  expect(options(['--backend', 'capsula'])['reuse-capsula']).toBeUndefined();
  expect(options(['--backend', 'both', '--reuse-capsula', '--starter'])['reuse-capsula']).toBe(true);
  for (const args of [
    [],
    ['--backend', 'docker'],
    ['--backend', 'capsula', '--model', 'm'],
    ['--backend', 'both', '--artifacts', 'answers'],
  ]) {
    expect(() => options([...args, '--reuse-capsula'])).toThrow();
  }
});

test('resident mode only accepts trusted jobs in a private reused guest', () => {
  for (const args of [
    [],
    ['--backend', 'capsula'],
    ['--backend', 'both', '--reuse-capsula', '--model', 'test'],
    ['--backend', 'capsula', '--reuse-capsula', '--artifacts', 'dir'],
  ]) {
    expect(() => options([...args, '--reuse-runtime'])).toThrow();
  }
  expect(options(['--backend', 'both', '--reuse-capsula', '--reuse-runtime'])['reuse-runtime']).toBe(true);
  for (const id of tasks) {
    const task = prepare(id);
    const ordinary = payload(task, task.reference);
    const resident = payload(task, task.reference, true);
    expect(resident.answerHash).toBe(ordinary.answerHash);
    expect(resident.verifierHash).not.toBe(ordinary.verifierHash);
    expect(resident.script).toContain('BENCH_PIPE');
    expect(ordinary.script).not.toContain('BENCH_PIPE');
  }
});
