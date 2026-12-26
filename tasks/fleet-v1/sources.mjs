const sha = '1'.repeat(40);
const file = (path, mode = '100644', type = 'blob') => ({ path, mode, type });

export const sources = [
  {
    id: 'tree-integrity',
    title: 'Reject incomplete upstream trees',
    description:
      'Given a Git tree response and requested ref, accept only explicit truncated=false and a 40-character lowercase hex sha. Require an exact SHA match unless the requested ref is HEAD. Return a boolean.',
    broken: (tree, ref) => !tree.truncated,
    fixed: (tree, ref) =>
      tree.truncated === false && /^[a-f0-9]{40}$/.test(tree.sha) && (ref === 'HEAD' || ref === tree.sha),
    cases: [
      ['wrong revision', [{ sha, truncated: false }, '2'.repeat(40)], false],
      ['current', [{ sha, truncated: false }, 'HEAD'], true],
      ['pinned', [{ sha, truncated: false }, sha], true],
      ['incomplete', [{ sha, truncated: true }, sha], false],
      ['missing flag', [{ sha }, 'HEAD'], false],
      ['invalid hash', [{ sha: 'F'.repeat(40), truncated: false }, 'HEAD'], false],
      ['short hash', [{ sha: 'abc', truncated: false }, 'HEAD'], false],
    ],
  },
  {
    id: 'tree-files',
    title: 'Limit the source index to regular blobs',
    description:
      'Return paths in tree order only for blob entries with mode string 100644. Exclude links, directories, executable files and submodules.',
    broken: (entries) => entries.filter((e) => e.type === 'blob').map((e) => e.path),
    fixed: (entries) => entries.filter((e) => e.type === 'blob' && e.mode === '100644').map((e) => e.path),
    cases: [
      ['link', [[file('readme'), file('link', '120000')]], ['readme']],
      ['executable', [[file('hook', '100755')]], []],
      ['wrong type', [[file('dir', '100644', 'tree'), file('sub', '160000', 'commit')]], []],
      ['order', [[file('z'), file('a'), file('b', 100644)]], ['z', 'a']],
    ],
  },
  {
    id: 'catalog-drift',
    title: 'Detect upstream skill additions and removals',
    description:
      'Given before and after path lists, watched paths and a root ending in slash, return sorted unique paths present in only one list under root ending in /SKILL.md. Omit watched files.',
    broken: (before, after, watched, root) => after.filter((p) => !before.includes(p)),
    fixed: (before, after, watched, root) =>
      [...new Set([...before, ...after])]
        .filter(
          (p) =>
            p.startsWith(root) &&
            p.endsWith('/SKILL.md') &&
            !watched.includes(p) &&
            before.includes(p) !== after.includes(p),
        )
        .sort(),
    cases: [
      ['removal', [['s/a/SKILL.md'], [], [], 's/'], ['s/a/SKILL.md']],
      [
        'ignore unrelated',
        [[], ['s/x/LICENSE', 'other/b/SKILL.md', 's/b/SKILL.md'], ['s/b/SKILL.md'], 's/'],
        [],
      ],
      [
        'move',
        [['s/z/SKILL.md'], ['s/a/SKILL.md', 's/a/SKILL.md'], [], 's/'],
        ['s/a/SKILL.md', 's/z/SKILL.md'],
      ],
      ['stable', [['x/s/a/SKILL.md'], ['x/s/a/SKILL.md'], [], 'x/s/'], []],
    ],
  },
  {
    id: 'license-watch',
    title: 'Include licensing in source review',
    description:
      'Given before and after path-to-hash objects, a watched path array and root ending in skills/, append the sibling LICENSE path to the watch list. Return [path,status] pairs in watch order for changed or missing files. Return null if a reviewed file was absent before.',
    broken: (before, after, watched, root) =>
      watched.filter((p) => before[p] !== after[p]).map((p) => [p, 'changed']),
    fixed: (before, after, watched, root) => {
      const result = [];
      for (const p of [...watched, root.slice(0, -7) + 'LICENSE']) {
        if (!Object.hasOwn(before, p)) return null;
        if (before[p] !== after[p]) result.push([p, Object.hasOwn(after, p) ? 'changed' : 'missing']);
      }
      return result;
    },
    cases: [
      ['license drift', [{ LICENSE: 'a' }, { LICENSE: 'b' }, [], 'skills/'], [['LICENSE', 'changed']]],
      [
        'nested root',
        [{ 'x/LICENSE': 'a', f: '1' }, { f: '2' }, ['f'], 'x/skills/'],
        [
          ['f', 'changed'],
          ['x/LICENSE', 'missing'],
        ],
      ],
      ['unreviewed', [{ LICENSE: 'x' }, { LICENSE: 'x' }, ['f'], 'skills/'], null],
      ['stable', [{ LICENSE: 'x' }, { LICENSE: 'x', other: 'y' }, [], 'skills/'], []],
    ],
  },
  {
    id: 'review-exit',
    title: 'Preserve incomplete source checks',
    description:
      'Combine per-source exit codes. Return 1 if any source check is incomplete (1), else 2 if any needs review (2), else 0. Accept an empty list.',
    broken: (codes) => Math.max(0, ...codes),
    fixed: (codes) => (codes.includes(1) ? 1 : codes.includes(2) ? 2 : 0),
    cases: [
      ['failure before drift', [[1, 0, 2]], 1],
      ['failure after drift', [[2, 1, 0]], 1],
      ['review', [[0, 2, 0]], 2],
      ['current', [[0, 0]], 0],
      ['no sources', [[]], 0],
    ],
  },
].map((task) => ({ ...task, source: 'the-skills@5dcf7c1/skills/update-skill-sources/scripts/check.mjs' }));
