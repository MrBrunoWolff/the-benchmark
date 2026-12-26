import test from 'node:test';
import assert from 'node:assert/strict';
import { fleet, materialize } from '../../tasks/fleet-v1/index.mjs';
import { parseConfig } from '../lib/config.mjs';

import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { toggleComparison, skillComparison, comparisonDifferences } from '../lib/comparison.mjs';
import { parseCheckReport } from '../lib/checks.mjs';

test('fleet is opt-in and cannot mix controls with foundations', () => {
  const base = { kind: 'tasks', model: 'local' };
  assert.equal(parseConfig(base).tasks.length, 3);
  assert.equal(fleet.length, 20);
  assert.equal(new Set(fleet.map((t) => t.id)).size, 20);
  assert.throws(() => parseConfig({ ...base, tasks: [fleet[0].id, 'money-split'] }));
  assert.throws(() => parseConfig({ ...base, skillMode: 'guided' }));
});

test('engineering tasks expose only public source references or generic categories', () => {
  for (const { source } of fleet) {
    assert.match(source, /^(?:(?:the-benchmark|the-starter-kit|the-skills)@[a-f0-9]{7}\/.+|Deployment checks|Event processing|Calendar queries|Geocoding)$/);
  }
});

test('compare both skill modes for one model', () => {
  const runs = ['baseline', 'guided'].map((id) => ({
    id,
    config: { kind: 'tasks', tasks: ['npm-version'], model: 'm', skillMode: id },
  }));
  assert.deepEqual(toggleComparison(['baseline'], runs[1], runs), ['baseline', 'guided']);
  assert.deepEqual(comparisonDifferences(runs), ['Skill mode']);
});

for (const task of fleet)
  test(task.id + ' rejects starter and passes reference', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'fleet-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const base = materialize(join(root, 'baseline'), task.id, 'baseline');
    const guided = materialize(join(root, 'guided'), task.id, 'guided');
    const read = (file) => readFileSync(join(base, file), 'utf8');
    const prompt = readFileSync(join(guided, 'instruction.md'), 'utf8');
    assert.ok(prompt.startsWith(read('instruction.md')));
    assert.ok(prompt.includes('name: ' + task.skill));
    assert.ok(!read('instruction.md').includes('name: '));
    for (const file of readdirSync(base, { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    )) {
      if (file.name === 'instruction.md') continue;
      const suffix = join(file.parentPath, file.name).slice(base.length);
      assert.equal(read(suffix), readFileSync(join(guided, suffix), 'utf8'));
    }
    const app = join(base, 'environment');
    const tests = join(base, 'tests');
    // Redirect only container paths. Execute the same verifier and reference script as Harbor.
    writeFileSync(join(tests, 'checks.mjs'), read('tests/checks.mjs').replace('/app/', app + '/'));
    writeFileSync(
      join(tests, 'verify.mjs'),
      read('tests/verify.mjs')
        .replaceAll('/tests/', tests + '/')
        .replaceAll('/logs/verifier/', base + '/'),
    );
    for (const solved of [false, true]) {
      if (solved) {
        const shell = spawnSync('bash', [], {
          cwd: app,
          input: read('solution/solve.sh').replace('/app/task.mjs', 'task.mjs'),
        });
        assert.ifError(shell.error);
        assert.equal(shell.status, 0, String(shell.stderr));
      }
      const run = spawnSync(process.execPath, [join(tests, 'verify.mjs')], {
        cwd: app,
        encoding: 'utf8',
        timeout: 5000,
        env: { PATH: process.env.PATH },
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /VERIFIED /, run.stderr);
      assert.equal(read('reward.txt'), solved ? '1' : '0', run.stdout);
      const report = parseCheckReport(JSON.parse(read('check-results.json')));
      assert.ok(report?.verifierHash);
      assert.ok(report.checks.length >= 4);
      assert.equal(report.checks[0].status, solved ? 'passed' : 'failed');
      assert.ok(report.checks.slice(1).some((c) => c.status === 'failed') || solved);
    }
  });

test('skill scores count missing attempts and exclude unrelated tasks', () => {
  const run = {
    config: { tasks: ['a', 'b', 'c'], repeats: 2 },
    skillByTask: { a: 'hillclimb', b: 'hillclimb', c: 'debug-runtime' },
    trials: [
      { task: 'a', status: 'passed' },
      { task: 'a', status: 'failed' },
      { task: 'b', status: 'error' },
      { task: 'c', status: 'passed' },
    ],
  };
  assert.deepEqual(skillComparison(run, 'hillclimb'), { passed: 1, graded: 2, planned: 4 });
  assert.equal(skillComparison(run, 'engineering-rigor'), null);
});
