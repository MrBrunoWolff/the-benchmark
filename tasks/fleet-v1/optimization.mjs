// Deterministic work budgets avoid host-dependent timing thresholds.
const events = 'venturo-events@cc6cd50/src/routes/index.tsx';
const ids = Array.from({ length: 100 }, (_, i) => String(i));
const rows = ids.map((id, i) => ({ id, date: 'today', completed: i % 2 === 0 }));

export const optimization = [
  {
    id: 'holiday-limit',
    title: 'Stop after six upcoming holidays',
    source: 'the-system-one@03e4d1a/src/server/data-tools.ts',
    description:
      'Given holiday records and today (ISO date), return the first six names in input order dated today or later. Skip missing dates and default nullish names to Holiday. Stop reading after the sixth match.',
    broken: (data, today) =>
      data
        .filter((h) => h.date >= today)
        .slice(0, 6)
        .map((h) => h.name ?? 'Holiday'),
    fixed: (data, today) => {
      const names = [];
      for (const h of data) {
        if (h.date >= today) names.push(h.name ?? 'Holiday');
        if (names.length === 6) break;
      }
      return names;
    },
    cases: [
      [
        'early exit',
        [ids.slice(0, 9).map((name) => ({ date: '2026-01-01', name })), '2026-01-01'],
        ids.slice(0, 6),
        6,
      ],
      [
        'missing fields',
        [[{}, { date: '2025-12-31' }, { date: '2026-01-01' }], '2026-01-01'],
        ['Holiday'],
        3,
      ],
      [
        'late matches',
        [[{}, ...ids.map((name) => ({ name, date: '2027-01-01' }))], '2026-12-31'],
        ids.slice(0, 6),
        7,
      ],
      ['no data', [[], '2026-01-01'], [], 0],
    ],
  },
  {
    id: 'place-candidates',
    title: 'Bound weather geocoding candidates',
    source: 'the-system-one@03e4d1a/src/server/weather.ts',
    description:
      'Return the first two distinct trimmed strings longer than one character, case sensitive. Stop reading once both candidates are found.',
    broken: (spans) => [...new Set(spans.map((s) => s.trim()).filter((s) => s.length > 1))].slice(0, 2),
    fixed: (spans) => {
      const result = new Set();
      for (const s of spans) {
        if (s.trim().length > 1) result.add(s.trim());
        if (result.size === 2) break;
      }
      return [...result];
    },
    cases: [
      ['two candidates', [[' Rio ', 'Oslo', 'Paris']], ['Rio', 'Oslo'], 2],
      ['duplicates', [['A', 'São Paulo', ' São Paulo ', 'rio', 'Rio']], ['São Paulo', 'rio'], 4],
      ['case', [['AA', 'aa', ...ids]], ['AA', 'aa'], 2],
      ['none', [[' ', 'x']], [], 2],
    ],
  },
  {
    id: 'event-lookup',
    title: 'Batch event lookup without repeated scans',
    source: events,
    description:
      'Given event records and requested string IDs, return the first matching record or null per ID in request order, including repeats. Read the event list at most once.',
    broken: (events, ids) => ids.map((id) => events.find((e) => e.id === id) ?? null),
    fixed: (events, ids) => {
      const index = new Map();
      for (const event of events) if (!index.has(event.id)) index.set(event.id, event);
      return ids.map((id) => index.get(id) ?? null);
    },
    cases: [
      [
        'repeat',
        [
          [{ id: 'a' }, { id: 'b' }],
          ['b', 'b'],
        ],
        [{ id: 'b' }, { id: 'b' }],
        2,
      ],
      [
        'first wins',
        [
          [
            { id: 'x', n: 1 },
            { id: 'x', n: 2 },
          ],
          ['x', 'toString'],
        ],
        [{ id: 'x', n: 1 }, null],
        2,
      ],
      ['reverse batch', [rows, [...ids].reverse()], [...rows].reverse(), 100],
      ['absent', [[], ['a']], [null], 0],
    ],
  },
  {
    id: 'unread-events',
    title: 'Count unread events for multiple dates',
    source: events,
    description:
      'Given events, dates and viewed IDs, return counts per requested date in order. Count only incomplete events with matching date and unseen id. Read the event list at most once.',
    broken: (events, dates, viewed) =>
      dates.map((d) => events.filter((e) => e.date === d && !e.completed && !viewed.includes(e.id)).length),
    fixed: (events, dates, viewed) => {
      const seen = new Set(viewed),
        counts = new Map();
      for (const e of events)
        if (!e.completed && !seen.has(e.id)) counts.set(e.date, (counts.get(e.date) ?? 0) + 1);
      return dates.map((d) => counts.get(d) ?? 0);
    },
    cases: [
      ['two dates', [[{ id: 'x', date: 'a' }], ['a', 'b'], []], [1, 0], 1],
      ['viewed and completed', [rows, ['today', 'tomorrow', 'today'], ['1', '2']], [49, 0, 49], 100],
      ['undated', [[{ id: 'x' }], ['a'], []], [0], 1],
      ['empty', [[], ['a'], []], [0], 0],
    ],
  },
  {
    id: 'trial-counts',
    title: 'Aggregate Studio outcomes in one pass',
    source: 'the-benchmark@d25fc4d/studio/lib/results.mjs',
    description:
      'Return counts in order for passed, failed, error and setup_error status strings. Ignore all other statuses. Read the input at most once.',
    broken: (statuses) =>
      ['passed', 'failed', 'error', 'setup_error'].map((s) => statuses.filter((x) => x === s).length),
    fixed: (statuses) => {
      const counts = [0, 0, 0, 0];
      for (const s of statuses) {
        const i = ['passed', 'failed', 'error', 'setup_error'].indexOf(s);
        if (i >= 0) counts[i]++;
      }
      return counts;
    },
    cases: [
      ['partial', [['failed', 'passed', 'passed']], [2, 1, 0, 0], 3],
      ['errors', [['setup_error', 'error', 'setup_error', 'running']], [0, 0, 1, 2], 4],
      ['many trials', [ids.map((_, i) => (i % 2 ? 'failed' : 'error'))], [0, 50, 50, 0], 100],
      ['empty', [[]], [0, 0, 0, 0], 0],
    ],
  },
];
