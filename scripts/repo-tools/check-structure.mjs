// Structure gate. Fails on quality-control changes that were not authorized, new structural
// lint violations, a growing suppression baseline and unused exports in enforced packages.
// Prints, for review, how existing violations changed size and what is unused in the files
// you touched in other packages.
//
// Usage: pnpm check:structure [--target <ref>] [--prune] [--allow-control-change <revision>]
//   --target                compare with the merge base of <ref> and HEAD (default origin/main)
//   --prune                 shrink eslint-suppressions.json after fixing inherited debt
//   --allow-control-change  the reviewed revision of a commissioned tooling Change; controls
//                           must be exactly as they are there (works after a squash)
// The locked join runs the target's copy of this script, not the candidate's:
//   git show <target>:scripts/repo-tools/check-structure.mjs | node --input-type=module - --target <target>
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { ESLint } from 'eslint';

const CONFIG = 'eslint.quality.config.mjs';
const SUPPRESSIONS = 'eslint-suppressions.json';
const SOURCE_GLOBS = [
  'apps/*/{src,app}/**/*.{ts,tsx}',
  'packages/*/*/src/**/*.{ts,tsx}',
];
// Files that decide what passes. Changing them needs an authorized tooling Change.
const CONTROL_FILES = [
  CONFIG,
  'eslint.code-suppressions.json',
  'knip.json',
  'scripts/repo-tools/check-structure.mjs',
  '.githooks/pre-push',
  '.github/workflows/structure.yml',
];
// Packages with no unused production exports. Add a package once it is clean; never remove one.
const KNIP_ENFORCED = [
  'packages/foundation/config',
  'packages/web/admin',
  'packages/web/authn',
];
const KNIP = ['exec', 'knip', '--production', '--include-entry-exports'];

const args = process.argv.slice(2);
const option = (name) =>
  args.includes(name) ? (args[args.indexOf(name) + 1] ?? '') : undefined;
const target = option('--target') ?? 'origin/main';
const authorized = option('--allow-control-change');

const git = (...a) =>
  execFileSync('git', a, {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
const lines = (text) => text.split('\n').filter(Boolean);
const run = (cmd, a) => spawnSync(cmd, a, { stdio: 'inherit' }).status;
const fail = (problems) => {
  console.error(
    `\ncheck:structure FAILED against ${target} (${base.slice(0, 9)}):\n- ${problems.join('\n- ')}`,
  );
  process.exit(1);
};
// A file at a revision, or in the working tree when no revision is given.
const read = (revision, path) => {
  try {
    return revision
      ? git('show', `${revision}:${path}`)
      : readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
};

process.chdir(git('rev-parse', '--show-toplevel'));
const base = git('merge-base', target, 'HEAD');
const changedSince = (revision, ...paths) => [
  ...lines(git('diff', '--name-only', revision, '--', ...paths)),
  ...lines(git('ls-files', '--others', '--exclude-standard', '--', ...paths)),
];

// 1. Quality controls. Without authorization they must match the base. With it, they must
// match the reviewed candidate revision exactly. Content, not ancestry: a squash join does not
// descend from the reviewed revision, and any later control edit still differs from it.
let reference = base;
if (authorized !== undefined)
  try {
    reference = git('rev-parse', '--verify', `${authorized}^{commit}`);
  } catch {
    fail([
      `--allow-control-change ${authorized} is not a commit in this repository.`,
    ]);
  }
// The gate and ordinary lint commands, and how the lockfile resolves the tools it runs (version, peers, patches,
// overrides). Unrelated dependency edits do not touch these lines. This keeps the gate's tools
// from changing silently; it is not a supply-chain guarantee.
const PROTECTED_SCRIPTS = ['check:structure', 'lint', 'lint:typed', 'lint:web'];
const settings = (revision) => {
  const lock = read(revision, 'pnpm-lock.yaml') ?? '';
  const root = /\n {2}\.:\n([\s\S]*?)(\n {2}\S|$)/.exec(lock)?.[1] ?? '';
  return JSON.stringify([
    PROTECTED_SCRIPTS.map(
      (name) =>
        JSON.parse(read(revision, 'package.json') ?? '{}').scripts?.[name],
    ),
    root.match(/^ {6}(eslint|knip|typescript-eslint):\n.*\n.*$/gm),
    lines(lock.slice(0, lock.indexOf('\nimporters:'))).filter((l) =>
      /eslint|knip/.test(l),
    ),
  ]);
};
const controlChanges = changedSince(reference, ...CONTROL_FILES);
if (settings(reference) !== settings())
  controlChanges.push(
    'package.json check:structure, lint, lint:typed or lint:web script, or pnpm-lock.yaml tool resolution',
  );
const suppressionsAt = (revision) =>
  JSON.parse(read(revision, SUPPRESSIONS) ?? '{}');
const allowed = suppressionsAt(reference);
const grown = Object.entries(suppressionsAt()).flatMap(([file, rules]) =>
  Object.entries(rules)
    .filter(([rule, { count }]) => count > (allowed[file]?.[rule]?.count ?? 0))
    .map(([rule]) => `${file} ${rule}`),
);
if (grown.length)
  controlChanges.push(
    `${SUPPRESSIONS} grew for ${grown.length} file/rule pairs, e.g. ${grown.slice(0, 3).join(', ')}`,
  );
// Fail before --prune can write anything.
if (controlChanges.length)
  fail([
    `Quality controls ${authorized ? `differ from the authorized revision ${authorized}` : 'changed without an authorized tooling Change'}:\n  ${controlChanges.join('\n  ')}`,
  ]);
if (authorized)
  console.log(
    `Authorized control changes, as reviewed at ${authorized}:\n  ${[
      ...changedSince(base, ...CONTROL_FILES),
      ...(settings(base) === settings()
        ? []
        : ['gate or ordinary lint command, or tool resolution']),
    ].join('\n  ')}`,
  );

// 2. Structural lint against the baseline: no new violations, no more per file and rule.
const failures = [];
const eslintArgs = [
  'exec',
  'eslint',
  '-c',
  CONFIG,
  '--no-warn-ignored',
  '--quiet',
  ...SOURCE_GLOBS,
];
if (args.includes('--prune')) {
  run('pnpm', [...eslintArgs, '--prune-suppressions']);
  // ESLint only prunes files it lints, so drop entries for deleted files here.
  const kept = Object.entries(suppressionsAt()).filter(([file]) =>
    existsSync(file),
  );
  writeFileSync(
    SUPPRESSIONS,
    `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`,
  );
}
const lint = run('pnpm', eslintArgs);
if (
  lint === 2 ||
  Object.keys(suppressionsAt()).some((file) => !existsSync(file))
)
  failures.push(
    'Inherited debt was fixed; run `pnpm check:structure --prune` to shrink the baseline.',
  );
else if (lint !== 0)
  failures.push(
    'New structural violations (listed above). Fix the code; never edit controls to pass.',
  );

// 3. Unused production exports: blocking in enforced packages.
if (
  run('pnpm', [
    ...KNIP,
    '--no-progress',
    ...KNIP_ENFORCED.flatMap((p) => ['-W', p]),
  ]) !== 0
)
  failures.push(
    'Unused production exports in an enforced package (listed above).',
  );

// 4. For review, not blocking.
const changed = changedSince(base);
// Unused exports and files in the files this Change touched in other packages.
const touched = [
  ...new Set(
    changed.map((f) => /^(apps\/[^/]+|packages\/[^/]+\/[^/]+)\//.exec(f)?.[1]),
  ),
].filter(
  (w) => w && !KNIP_ENFORCED.includes(w) && existsSync(`${w}/package.json`),
);
if (touched.length) {
  const report = JSON.parse(
    execFileSync(
      'pnpm',
      [
        ...KNIP,
        '--no-exit-code',
        '--reporter',
        'json',
        ...touched.flatMap((w) => ['-W', w]),
      ],
      {
        encoding: 'utf8',
        maxBuffer: 64 << 20,
      },
    ),
  );
  for (const issue of report.issues.filter((i) => changed.includes(i.file))) {
    const found = Object.entries(issue).flatMap(([kind, items]) =>
      Array.isArray(items) ? items.map((item) => `${kind}: ${item.name}`) : [],
    );
    if (found.length)
      console.log(
        `Unused in ${issue.file} (not blocking):\n  ${found.join('\n  ')}`,
      );
  }
}
// How existing violations in changed files changed size, including growth the count misses.
// Approximate: messages are paired by rule and wording, not by tracking function identity.
const eslint = new ESLint({ overrideConfigFile: CONFIG });
const shape = (m) => `${m.ruleId}: ${m.message.replace(/\d+/g, '#')}`;
const messages = (results) =>
  results.flatMap((r) => r.messages.filter((m) => m.ruleId));
for (const file of lines(
  git('diff', '--name-only', '--diff-filter=M', base, '--', '*.ts', '*.tsx'),
)) {
  if (!(await eslint.calculateConfigForFile(file))) continue;
  const before = messages(
    await eslint.lintText(read(base, file) ?? '', { filePath: file }),
  );
  const after = messages(await eslint.lintFiles([file]));
  const unmatched = [...before];
  const report = after.flatMap((m) => {
    const i = unmatched.findIndex((b) => shape(b) === shape(m));
    const was = i === -1 ? undefined : unmatched.splice(i, 1)[0];
    return was?.message === m.message
      ? []
      : [`  ${was ? `was: ${was.message}\n  now: ` : 'new: '}${m.message}`];
  });
  if (report.length)
    console.log(`Structure changed in ${file}:\n${report.join('\n')}`);
}

if (failures.length) fail(failures);
console.log(
  `\ncheck:structure passed against ${target} (${base.slice(0, 9)}).`,
);
