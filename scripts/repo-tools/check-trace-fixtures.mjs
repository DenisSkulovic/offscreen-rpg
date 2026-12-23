// Shared fixtures of the trace check's witnesses: a throwaway repository and its sets.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const CHECK = new URL('./check-trace.mjs', import.meta.url).pathname;
export const BASE = `# Demo requirements

Component requirements, ID prefix \`DM\`.

## Required behavior

- **DM-1** Works. (inspection)
`;
const table = (head, rows) =>
  `| ${head} |\n| --- | --- | --- |\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`;
export const SET = (folders, files) =>
  `${BASE}\n## Files\n\nThe files.\n\n${table('Folder | Holds | May import from', folders)}\n${table('File | Its job | Must not hold', files)}`;
export const folder = (name, may = 'none') => [`\`${name}\``, 'Things', may];
export const file = (name, mark = '') => [
  `\`${name}\`${mark}`,
  'A job',
  'The rest',
];

export const check = (root, ...args) => {
  const result = spawnSync('node', [CHECK, ...args, root], {
    encoding: 'utf8',
  });
  return { status: result.status, out: result.stdout };
};
// Builds a repository of workspaces, each with a set, a README and source files.
export const build = (units) => {
  const root = mkdtempSync(join(tmpdir(), 'check-trace-'));
  const write = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  write(
    'pnpm-workspace.yaml',
    'packages:\n  - packages/*\n  - apps/*\n  - tools/*\ncatalog:\n  a: 1\n',
  );
  for (const [unit, { set, src = {}, tests = {} }] of Object.entries(units)) {
    write(`${unit}/package.json`, '{}');
    write(
      `${unit}/README.md`,
      '# Demo\n\nRequirements: [REQUIREMENTS.md](REQUIREMENTS.md).\n',
    );
    write(`${unit}/REQUIREMENTS.md`, set);
    for (const [name, body] of Object.entries(src))
      write(`${unit}/src/${name}`, body);
    for (const [name, body] of Object.entries(tests))
      write(`${unit}/test/${name}`, body);
  }
  return root;
};
export const run = (units) => check(build(units));
export const demo = (folders, files, src) =>
  run({ 'packages/demo': { set: SET(folders, files), src } });

const AGREE = /rule 6 FAIL: file list and code disagree: 0\n/;
export const passes = (r) => {
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, AGREE);
};
/** Only rule 8, which reads the same sample's test files, may refuse it. */
export const listAgrees = (r) => {
  assert.match(r.out, AGREE);
  for (const rule of [2, 5])
    assert.match(r.out, new RegExp(`rule ${rule} FAIL: .*: 0\\n`));
};
export const refuses = (r, ...findings) => {
  assert.equal(r.status, 1, r.out);
  for (const finding of findings) assert.match(r.out, finding);
};
