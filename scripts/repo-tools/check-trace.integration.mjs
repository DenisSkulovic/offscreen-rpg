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

// Builds a one-workspace repository: a set, a README and test files; returns the check result.
const run = ({ set, readme, tests = {}, env = {} }) => {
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
