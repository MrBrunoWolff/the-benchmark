// Reduced reproductions. The first case doubles as the public regression example.
const publish = 'the-benchmark@6fe6393/scripts/publish-npm.mjs';
const deploy = 'venturo-events@5de8994/scripts/production-checks.ts';
const scaffold = 'the-starter-kit@997ee99/lib/scaffold.mjs';
const machine = 'the-benchmark@c28439d/studio/lib/machine.mjs';

export const debug = [
  {
    id: 'npm-version',
    title: 'Confirm a published version',
    source: publish,
    description:
      'Given parsed npm output and a target string, return true only for that exact string or a singleton array containing it.',
    broken: (value, target) => value === target,
    fixed: (value, target) =>
      value === target || (Array.isArray(value) && value.length === 1 && value[0] === target),
    cases: [
      ['npm 12', [['1.2.3'], '1.2.3'], true],
      ['prerelease singleton', [['2.0.0-rc.1'], '2.0.0-rc.1'], true],
      ['legacy CLI', ['0.7.1', '0.7.1'], true],
      ['ambiguous versions', [['1', '2'], '2'], false],
      ['nested list', [[['1']], '1'], false],
      ['mismatch', ['1.10', '1.1'], false],
      ['missing output', [null, '1'], false],
    ],
  },
  {
    id: 'npm-poll',
    title: 'Distinguish registry misses from outages',
    source: publish,
    description:
      'After publishing, inspect lookup codes in order. Only E404 permits another poll. Return [outcome, lookups] with OK → ready, other errors → failed, exhausted input → timeout.',
    broken: (codes) =>
      codes.includes('OK') ? ['ready', codes.indexOf('OK') + 1] : ['timeout', codes.length],
    fixed: (codes) => {
      for (const [i, code] of codes.entries())
        if (code !== 'E404') return [code === 'OK' ? 'ready' : 'failed', i + 1];
      return ['timeout', codes.length];
    },
    cases: [
      ['auth failure', [['E401', 'OK']], ['failed', 1]],
      ['delayed scan', [['E404', 'E404', 'OK', 'E500']], ['ready', 3]],
      ['missing', [['E404']], ['timeout', 1]],
      ['no budget', [[]], ['timeout', 0]],
      ['network error', [['E404', 'ECONNRESET']], ['failed', 2]],
    ],
  },
  {
    id: 'game-layers',
    title: 'Include shared 3D assets',
    source: scaffold,
    description:
      'Return scaffold layers for game-2d or game-3d. Preserve the existing blank/demo order and append game-3d-common for both 3D variants only.',
    broken: (template, blank) => [
      'game',
      blank ? 'game-blank' : 'game-demo',
      template + (blank ? '-blank' : ''),
    ],
    fixed: (template, blank) => [
      'game',
      blank ? 'game-blank' : 'game-demo',
      template + (blank ? '-blank' : ''),
      ...(template === 'game-3d' ? ['game-3d-common'] : []),
    ],
    cases: [
      ['blank 3D', ['game-3d', true], ['game', 'game-blank', 'game-3d-blank', 'game-3d-common']],
      ['demo 3D', ['game-3d', false], ['game', 'game-demo', 'game-3d', 'game-3d-common']],
      ['blank 2D', ['game-2d', true], ['game', 'game-blank', 'game-2d-blank']],
      ['demo 2D', ['game-2d', false], ['game', 'game-demo', 'game-2d']],
    ],
  },
  {
    id: 'memory-units',
    title: 'Parse LM Studio memory estimates',
    source: machine,
    description:
      'Read GPU Memory and Total Memory fields (case insensitive, spaces after colon). Return [gpu,total] in GiB, null for absent or unsupported fields. Accept GiB, MiB, GB and MB. Multiply by bytes per unit then divide by 2^30.',
    broken: (text) =>
      ['GPU', 'Total'].map((k) => Number(text.split(k + ' Memory: ')[1]?.split(' ')[0]) || null),
    fixed: (text) =>
      ['GPU', 'Total'].map((k) => {
        const m = text.match(new RegExp(k + ' Memory: +([0-9.]+) (GiB|MiB|GB|MB)\\b', 'i'));
        return m
          ? (Number(m[1]) * { gib: 2 ** 30, mib: 2 ** 20, gb: 1e9, mb: 1e6 }[m[2].toLowerCase()]) / 2 ** 30
          : null;
      }),
    cases: [
      ['binary units', ['GPU Memory: 512 MiB\nTotal Memory: 2 GiB'], [0.5, 2]],
      ['decimal units', ['Total Memory: 1.5 GB\nGPU Memory: 20 MB'], [2e7 / 2 ** 30, 1.5e9 / 2 ** 30]],
      ['zero', ['gpu memory:   0 gib'], [0, null]],
      ['unsupported', ['Total Memory: 10 TB'], [null, null]],
    ],
  },
  {
    id: 'd1-binding',
    title: 'Verify the active D1 binding',
    source: deploy,
    description:
      'Given bindings and an expected database ID, check the first binding named DB of type d1. Prefer database_id, falling back to id only when null or absent. Return a boolean.',
    broken: (bindings, expected) => bindings.some((b) => b.id === expected),
    fixed: (bindings, expected) => {
      const db = bindings.find((b) => b.name === 'DB' && b.type === 'd1');
      return (db?.database_id ?? db?.id) === expected;
    },
    cases: [
      ['current format', [[{ name: 'DB', type: 'd1', database_id: 'live' }], 'live'], true],
      ['legacy format', [[{ name: 'DB', type: 'd1', database_id: null, id: 'v1' }], 'v1'], true],
      [
        'wrong resource',
        [
          [
            { name: 'DB', type: 'kv', id: 'a' },
            { name: 'OTHER', type: 'd1', id: 'a' },
          ],
          'a',
        ],
        false,
      ],
      ['conflict', [[{ name: 'DB', type: 'd1', database_id: 'b', id: 'a' }], 'a'], false],
      ['absent', [[], 'a'], false],
    ],
  },
];

export const rigor = [
  {
    id: 'traffic-split',
    title: 'Validate Worker rollout traffic',
    source: deploy,
    description:
      'Given [version ID, percentage] pairs, return positive-traffic IDs in order. Return null if any ID is empty, any percentage is not a finite number in [0,100], or total differs from 100 by more than 0.000001.',
    broken: (rows) => rows.map(([id]) => id),
    fixed: (rows) => {
      if (rows.some(([id, p]) => !id || !Number.isFinite(p) || p < 0 || p > 100)) return null;
      if (Math.abs(rows.reduce((s, [, p]) => s + p, 0) - 100) > 1e-6) return null;
      return rows.filter(([, p]) => p > 0).map(([id]) => id);
    },
    cases: [
      [
        'inactive version',
        [
          [
            ['a', 0],
            ['b', 100],
          ],
        ],
        ['b'],
      ],
      [
        'canary',
        [
          [
            ['b', 1],
            ['a', 98.9999999],
          ],
        ],
        ['b', 'a'],
      ],
      [
        'invalid pair',
        [
          [
            ['a', -2],
            ['b', 102],
          ],
        ],
        null,
      ],
      ['string percent', [[['a', '100']]], null],
      ['underallocated', [[['a', 99.99]]], null],
      ['unnamed', [[['', 100]]], null],
      ['empty', [[]], null],
    ],
  },
  {
    id: 'game-chunks',
    title: 'Enforce the game bundle budget',
    source: 'the-starter-kit@997ee99/scripts/build-fixtures.mjs',
    description:
      'Given an object of asset names to byte counts, pass only when at least one .js file exists and every .js file is at most 500000 bytes. Match case-sensitive suffixes. Return a boolean.',
    broken: (assets) => Object.values(assets).every((size) => size < 500000),
    fixed: (assets) => {
      const js = Object.keys(assets).filter((k) => k.endsWith('.js'));
      return js.length > 0 && js.every((k) => assets[k] <= 500000);
    },
    cases: [
      ['boundary', [{ 'three.js': 500000 }], true],
      ['missing JS', [{ 'app.js.map': 20 }], false],
      ['oversized vendor', [{ 'main.js': 1, 'vendor.js': 500001 }], false],
      ['ignore maps', [{ 'main.js': 2, 'main.js.map': 900000 }], true],
      ['empty build', [{}], false],
    ],
  },
  {
    id: 'model-inventory',
    title: 'Filter downloaded model keys',
    source: machine,
    description:
      'Return modelKey strings in input order for llm and vlm entries. Require an ASCII alphanumeric first character, followed only by ASCII alphanumerics or ._@/+:~- and exclude the exact suffix :cloud.',
    broken: (rows) => rows.filter((r) => r.type === 'llm').map((r) => r.modelKey),
    fixed: (rows) =>
      rows
        .filter(
          (r) =>
            ['llm', 'vlm'].includes(r.type) &&
            typeof r.modelKey === 'string' &&
            /^[a-z0-9][a-z0-9._@/+:~-]*$/i.test(r.modelKey) &&
            !r.modelKey.endsWith(':cloud'),
        )
        .map((r) => r.modelKey),
    cases: [
      ['vision', [[{ type: 'vlm', modelKey: 'Org/v-1@q4' }]], ['Org/v-1@q4']],
      [
        'mixed',
        [
          [
            { type: 'embedding', modelKey: 'e' },
            { type: 'llm', modelKey: 'a:cloud' },
            { type: 'llm', modelKey: 'a._+~:2' },
          ],
        ],
        ['a._+~:2'],
      ],
      ['bad keys', [['-flag', 'a b', null, 3, ''].map((modelKey) => ({ type: 'llm', modelKey }))], []],
      [
        'ordering',
        [
          [
            { type: 'llm', modelKey: 'z' },
            { type: 'vlm', modelKey: 'a' },
          ],
        ],
        ['z', 'a'],
      ],
    ],
  },
  {
    id: 'memory-budget',
    title: 'Budget shared and discrete memory',
    source: machine,
    description:
      'Given RAM GiB, GPU GiB (zero if absent) and unified flag, return [GPU budget, total budget]. Reserve max(6 GiB,20% RAM) from RAM. Unified GPU shares the total. Otherwise reserve 1.5 GiB from GPU or return null for absent GPU. Do not clamp.',
    broken: (ram, gpu, unified) => [gpu, ram + gpu - 6],
    fixed: (ram, gpu, unified) => {
      const total = ram - Math.max(6, ram * 0.2);
      return [unified ? total : gpu ? gpu - 1.5 : null, total];
    },
    cases: [
      ['unified', [16, 16, true], [10, 10]],
      ['discrete', [64, 12, false], [10.5, 51.2]],
      ['CPU only', [8, 0, false], [null, 2]],
      ['tight', [4, 1, false], [-0.5, -2]],
      ['shared without GPU report', [40, 0, true], [32, 32]],
    ],
  },
  {
    id: 'attempt-rate',
    title: 'Separate planned and graded success',
    source: 'the-benchmark@d25fc4d/studio/lib/results.mjs',
    description:
      'Given trial statuses and planned count, return [passes/planned, passes/graded]. Only passed and failed count as graded. A zero denominator gives null. With no observations both rates are null.',
    broken: (statuses, planned) => [statuses.filter((s) => s === 'passed').length / statuses.length, 1],
    fixed: (statuses, planned) => {
      const passed = statuses.filter((s) => s === 'passed').length;
      const graded = passed + statuses.filter((s) => s === 'failed').length;
      return [statuses.length && planned ? passed / planned : null, graded ? passed / graded : null];
    },
    cases: [
      ['interrupted', [['passed', 'failed', 'error'], 4], [0.25, 0.5]],
      ['no attempts', [[], 3], [null, null]],
      ['setup only', [['setup_error'], 1], [0, null]],
      ['failed', [['failed', 'failed'], 2], [0, 0]],
      ['success', [['passed'], 1], [1, 1]],
    ],
  },
];
