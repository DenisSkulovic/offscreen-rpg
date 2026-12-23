// Witness for the trace check: each rule refuses its case and passes the corrected one.
// Run: node --test scripts/repo-tools/check-trace.integration.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const CHECK = new URL('./check-trace.mjs', import.meta.url).pathname;
const SET = (...statements) =>
  `# Demo requirements\n\nComponent requirements, ID prefix \`DM\`.\n\n## Required behavior\n\n${statements.map((s) => `- **${s}`).join('\n')}\n`;

// Builds a one-workspace repository: a set, a README, source and test files; returns the check result.
const run = ({ set, readme, tests = {}, src = {}, env = {} }) => {
  const root = mkdtempSync(join(tmpdir(), 'check-trace-'));
  const files = {
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\ncatalog:\n  a: 1\n',
    'packages/demo/package.json': '{}',
    'packages/demo/REQUIREMENTS.md': set,
    'packages/demo/README.md':
      readme ?? '# Demo\n\nRequirements: [REQUIREMENTS.md](REQUIREMENTS.md).\n',
    ...Object.fromEntries(
      Object.entries(tests).map(([name, body]) => [
        `packages/demo/test/${name}`,
        body,
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(src).map(([name, body]) => [
        `packages/demo/src/${name}`,
        body,
      ]),
    ),
  };
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  const result = spawnSync('node', [CHECK, root], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: result.status, out: result.stdout };
};

test('a statement with a test, a method, or an expected failure passes', () => {
  const r = run({
    set: SET(
      'DM-1** Works.',
      'DM-2** Looks right. (inspection)',
      'DM-3** Later. (not built)',
    ),
    tests: {
      'a.test.mjs':
        "test('DM-1 works', () => {});\ntest('DM-3 later', { todo: true }, () => {});\n",
    },
  });
  assert.equal(r.status, 0, r.out);
});

test('the title of a table of cases counts as a test title', () => {
  const tests = (id) => ({
    'a.test.ts': `test.each<[string, () => void]>([\n  ['one', () => call(1)],\n  ['two', () => call(2)],\n])(\n  '${id} works for %s',\n  () => {},\n);\n`,
  });
  const works = run({ set: SET('DM-1** Works.'), tests: tests('DM-1') });
  assert.match(works.out, /rule 1 REPORT: [^\n]*: 0\n/);
  const missing = run({ set: SET('DM-1** Works.'), tests: tests('DM-9') });
  assert.equal(missing.status, 1);
  assert.match(missing.out, /cites DM-9, which does not exist/);
});

test('rule 1 reports a statement with no test and no method', () => {
  const r = run({ set: SET('DM-1** Works.'), env: { TRACE_BLOCKING: '1' } });
  assert.equal(r.status, 1);
  assert.match(r.out, /DM-1 has no test/);
});

test('rule 2 refuses a test citing an ID that does not exist', () => {
  const r = run({
    set: SET('DM-1** Works.'),
    tests: { 'a.test.mjs': "test('DM-1 DM-9 works', () => {});\n" },
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /cites DM-9, which does not exist/);
});

test('rule 3 refuses a (not built) statement without an expected-failure test, and the reverse', () => {
  const unmatched = run({
    set: SET('DM-1** Later. (not built)'),
    tests: { 'a.test.mjs': "test('DM-1 later', () => {});\n" },
    env: { TRACE_BLOCKING: '3' },
  });
  assert.equal(unmatched.status, 1);
  assert.match(unmatched.out, /DM-1 is \(not built\)/);
  const unmarked = run({
    set: SET('DM-1** Works.'),
    tests: { 'a.test.mjs': "it.fails('DM-1 works', () => {});\n" },
    env: { TRACE_BLOCKING: '3' },
  });
  assert.equal(unmarked.status, 1);
  assert.match(unmarked.out, /DM-1 is not marked/);
});

test('rule 4 reports a README that does not link the set', () => {
  const r = run({
    set: SET('DM-1** Works. (inspection)'),
    readme: '# Demo\n\nNo link.\n',
    env: { TRACE_BLOCKING: '4' },
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /README does not link/);
});

// A set of four statements (DM-2 retired) with a service table holding the given rows.
const LISTED = (...rows) =>
  `${SET(
    'DM-1** Works. (inspection)',
    'DM-3** Stays. (inspection)',
    'DM-4** Holds. (inspection)',
    'DM-5** Ends. (inspection)',
  )}
## Services

| Service | Responsible for | Statements | May call | Not its job |
| :------ | --------------- | ---------: | -------- | ----------- |
${rows.join('\n')}
`;
const ROW = (service, statements) =>
  `| ${service} | One thing | ${statements} | none | The rest |`;
const SERVICE = (name) => `export class ${name} {}\n`;
const AGREE = /rule 5 FAIL: service list and service files disagree: 0\n/;
const passes = (r) => {
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, AGREE);
};
const refuses = (r, ...findings) => {
  assert.equal(r.status, 1, r.out);
  for (const finding of findings) assert.match(r.out, finding);
};

test('rule 5 passes a list and service files that agree', () => {
  passes(
    run({
      set: LISTED(
        ROW('`FirstService`', 'DM-1, DM-3'),
        ROW('`SecondService`', 'DM-4 to DM-5'),
      ),
      src: {
        'first.service.ts': SERVICE('FirstService'),
        'deep/second.service.ts': SERVICE('SecondService'),
      },
    }),
  );
});

test('rule 5 refuses a service file that no row names', () => {
  refuses(
    run({
      set: LISTED(ROW('`FirstService`', 'DM-1')),
      src: {
        'first.service.ts': SERVICE('FirstService'),
        'stray.service.ts': SERVICE('StrayService'),
      },
    }),
    /stray\.service\.ts exports StrayService, which no row of .* names/,
  );
});

test('rule 5 refuses a service file that exports no service class', () => {
  refuses(
    run({
      set: LISTED(ROW('`FirstService`', 'DM-1')),
      src: {
        'first.service.ts': SERVICE('FirstService'),
        'odd.service.ts': 'export const odd = 1;\n',
      },
    }),
    /odd\.service\.ts exports no class named \*Service/,
  );
});

test('rule 5 refuses a row whose service has no file', () => {
  refuses(
    run({ set: LISTED(ROW('`GhostService`', 'DM-1')) }),
    /names GhostService, which no service file exports/,
  );
});

test('rule 5 passes a row marked (not built) that has no file', () => {
  passes(run({ set: LISTED(ROW('`LaterService` (not built)', 'DM-1')) }));
});

test('rule 5 refuses an ID the set does not declare, alone or ending a range', () => {
  refuses(
    run({
      set: LISTED(
        ROW('`FirstService` (not built)', 'DM-9'),
        ROW('`SecondService` (not built)', 'DM-2 to DM-4'),
        ROW('`ThirdService` (not built)', 'DM-5 to DM-8'),
      ),
    }),
    /cites DM-9, which the set does not declare/,
    /cites DM-2, which the set does not declare/,
    /cites DM-8, which the set does not declare/,
  );
  // DM-2 inside a range is a retired ID, not a citation of it.
  passes(
    run({ set: LISTED(ROW('`FirstService` (not built)', 'DM-1 to DM-4')) }),
  );
});

test('rule 5 refuses one ID in two rows, also through a range', () => {
  refuses(
    run({
      set: LISTED(
        ROW('`FirstService` (not built)', 'DM-1 to DM-4'),
        ROW('`SecondService` (not built)', 'DM-3'),
      ),
    }),
    /has DM-3 in more than one row/,
  );
});

test('rule 5 refuses a second row for the same service', () => {
  refuses(
    run({
      set: LISTED(ROW('`FirstService`', 'DM-1'), ROW('`FirstService`', 'DM-3')),
      src: { 'first.service.ts': SERVICE('FirstService') },
    }),
    /names FirstService in more than one row/,
  );
});

test('rule 5 refuses a reversed ID range', () => {
  refuses(
    run({ set: LISTED(ROW('`FirstService` (not built)', 'DM-5 to DM-3')) }),
    /cites the reversed range DM-5 to DM-3/,
  );
});

test('rule 5 does not check a set without the section', () => {
  passes(
    run({
      set: SET('DM-1** Works. (inspection)'),
      src: { 'stray.service.ts': SERVICE('StrayService') },
    }),
  );
});

test('rule 5 ignores service files under src/testing/', () => {
  passes(
    run({
      set: LISTED(),
      src: { 'testing/fake.service.ts': SERVICE('FakeService') },
    }),
  );
});

test('rule 5 does not read the table header and separator as services', () => {
  passes(run({ set: LISTED() }));
});

test('a candidate that adds a reported finding is refused; one that keeps the target findings passes', () => {
  const root = mkdtempSync(join(tmpdir(), 'check-trace-git-'));
  const write = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  const git = (...a) =>
    spawnSync(
      'git',
      ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a],
      {
        encoding: 'utf8',
      },
    );
  write('pnpm-workspace.yaml', 'packages:\n  - packages/*\ncatalog:\n  a: 1\n');
  write('packages/demo/package.json', '{}');
  write(
    'packages/demo/README.md',
    '# Demo\n\nRequirements: [REQUIREMENTS.md](REQUIREMENTS.md).\n',
  );
  write('packages/demo/REQUIREMENTS.md', SET('DM-1** Existing, untested.'));
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'target');
  const check = () =>
    spawnSync('node', [CHECK, '--target', 'HEAD', root], { encoding: 'utf8' });
  assert.equal(check().status, 0, 'an existing finding only reports');
  write(
    'packages/demo/REQUIREMENTS.md',
    SET('DM-1** Existing, untested.', 'DM-2** New, untested.'),
  );
  const added = check();
  assert.equal(added.status, 1);
  assert.match(added.stdout, /DM-2 has no test/);
});
