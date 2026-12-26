import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { debug, rigor } from './repairs.mjs';
import { optimization } from './optimization.mjs';
import { sources } from './sources.mjs';

const groups = {
  'debug-runtime': debug,
  'engineering-rigor': rigor,
  hillclimb: optimization,
  'update-skill-sources': sources,
};
const definitions = Object.entries(groups).flatMap(([skill, tasks]) =>
  tasks.map((task) => ({ ...task, skill })),
);
export const fleet = definitions.map(({ id, title, description, skill, source }) => ({
  id,
  title,
  description,
  skill,
  source,
  category: source.split('@')[0],
}));

// This function is serialized into the separate verifier and the public example.
function exercise(solve, [label, args, expected, limit]) {
  const original = structuredClone(args);
  let reads = 0;
  const inputs = [...args];
  if (limit !== undefined) {
    inputs[0] = new Proxy(args[0], {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
  }
  const actual = solve(...inputs);
  assert.deepStrictEqual(actual, expected, label);
  assert.deepStrictEqual(args, original, 'Input changed');
  if (limit !== undefined) assert.ok(reads <= limit, label + ': ' + reads + ' array reads, limit ' + limit);
}

function checker(cases, target) {
  return `import assert from 'node:assert/strict';
import { solve } from '${target}';
import { createChecks } from './check-runner.mjs';
${exercise}
const { check, finish } = createChecks();
const cases = ${JSON.stringify(cases)};
cases.forEach((row, i) => check('case-' + (i + 1), row[0], () => exercise(solve, row)));
finish();
`;
}

const template = fileURLToPath(new URL('../local-v1/money-split/', import.meta.url));
export function materialize(directory, id, mode) {
  const task = definitions.find((t) => t.id === id);
  if (!task || !['baseline', 'guided'].includes(mode)) throw Error('Invalid engineering task or skill mode');
  const path = join(directory, id);
  for (const sub of ['environment', 'solution', 'tests']) mkdirSync(join(path, sub), { recursive: true });
  const write = (file, data) =>
    writeFileSync(join(path, file), data, { mode: file.endsWith('.sh') ? 0o755 : 0o644 });
  for (const file of [
    'environment/Dockerfile',
    'tests/Dockerfile',
    'tests/test.sh',
    'tests/check-runner.mjs',
    'tests/verify.mjs',
  ]) {
    copyFileSync(join(template, file), join(path, file));
  }
  write('task.toml', readFileSync(join(template, 'task.toml'), 'utf8').replace('local-v1', 'fleet-v1'));
  const instructions = [
    task.title,
    task.description,
    'Repair the synchronous named export solve in /app/task.mjs without changing inputs. Use only built-in Node APIs. Run node example.mjs in /app for a public regression check. Other cases are hidden.',
    'This is an isolated reproduction. Work offline on this module only. Do not access upstream services, install tools or change repository pins.',
  ];
  if (task.skill === 'hillclimb')
    instructions.push(
      'The metric is numeric index reads on the original first array, counted with a Proxy. Use the stated stopping rule or a budget of one read per element. Preserve output on all inputs.',
    );
  if (mode === 'guided') {
    instructions.push(
      'Apply the relevant parts of this skill within the offline task constraints. Skip unavailable external steps.',
      readFileSync(new URL('./skills/' + task.skill + '.md', import.meta.url), 'utf8'),
    );
  }
  write('instruction.md', instructions.join('\n\n') + '\n');
  write('environment/task.mjs', 'export const solve = ' + task.broken + ';\n');
  copyFileSync(join(template, 'tests/check-runner.mjs'), join(path, 'environment/check-runner.mjs'));
  write('environment/example.mjs', checker(task.cases.slice(0, 1), './task.mjs'));
  write('tests/checks.mjs', checker(task.cases, '/app/task.mjs'));
  write(
    'solution/solve.sh',
    `#!/bin/bash
set -eu
cat > /app/task.mjs <<'REFERENCE_SOLUTION'
export const solve = ${task.fixed};
REFERENCE_SOLUTION
`,
  );
  return path;
}
