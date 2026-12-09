// Structure gate. Blocks new structural lint violations, unused exports in enforced packages,
// a growing suppression baseline and edits to the quality controls. Prints how existing
// violations changed size in the files you touched, for review.
//
// Usage: pnpm check:structure [--target <ref>] [--prune] [--allow-control-change]
//   --target                compare with the merge base of <ref> and HEAD (default origin/main)
//   --prune                 shrink eslint-suppressions.json after fixing inherited debt
//   --allow-control-change  only for an explicitly authorized tooling or harness Change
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

const args = process.argv.slice(2);
const option = (name) =>
  args.includes(name) ? (args[args.indexOf(name) + 1] ?? '') : undefined;
const target = option('--target') ?? 'origin/main';
const allowControlChange = args.includes('--allow-control-change');

const git = (...a) =>
  execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 }).trim();
const run = (cmd, a) => spawnSync(cmd, a, { stdio: 'inherit' }).status;
const atBase = (path) => {
  try {
    return git('show', `${base}:${path}`);
  } catch {
    return undefined;
  }
};
const changedSince = (...paths) =>
  [
    ...git('diff', '--name-only', base, '--', ...paths).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', '--', ...paths).split(
      '\n',
    ),
  ].filter(Boolean);

process.chdir(git('rev-parse', '--show-toplevel'));
const base = git('merge-base', target, 'HEAD');
const failures = [];

// 1. Quality controls: unchanged, or changed only by an authorized tooling Change.
const controlled = (pkg) =>
  JSON.stringify([
    pkg.scripts?.['check:structure'],
    pkg.devDependencies?.eslint,
    pkg.devDependencies?.knip,
    pkg.devDependencies?.['typescript-eslint'],
  ]);
const controlChanges = changedSince(...CONTROL_FILES);
const basePackage = atBase('package.json');
if (
  basePackage &&
  controlled(JSON.parse(basePackage)) !==
    controlled(JSON.parse(readFileSync('package.json', 'utf8')))
)
  controlChanges.push(
    'package.json (check:structure script or eslint/knip/typescript-eslint version)',
  );
const baseSuppressions = JSON.parse(atBase(SUPPRESSIONS) ?? '{}');
const suppressions = JSON.parse(readFileSync(SUPPRESSIONS, 'utf8'));
const grown = Object.entries(suppressions).flatMap(([file, rules]) =>
  Object.entries(rules)
    .filter(
      ([rule, { count }]) =>
        count > (baseSuppressions[file]?.[rule]?.count ?? 0),
    )
    .map(([rule]) => `${file} ${rule}`),
);
if (grown.length)
  controlChanges.push(
    `${SUPPRESSIONS} grew for ${grown.length} file/rule pairs, e.g. ${grown.slice(0, 3).join(', ')}`,
  );
if (controlChanges.length && !allowControlChange)
  failures.push(
    `Quality controls changed (needs an authorized tooling Change):\n  ${controlChanges.join('\n  ')}`,
  );
else if (controlChanges.length)
  console.log(`Authorized control changes:\n  ${controlChanges.join('\n  ')}`);

// 2. Structural lint against the baseline: no new violations, no more per file and rule.
const eslintArgs = [
  'exec',
  'eslint',
  '-c',
  CONFIG,
  '--no-warn-ignored',
  '--quiet',
  ...SOURCE_GLOBS,
];
const readSuppressions = () => JSON.parse(readFileSync(SUPPRESSIONS, 'utf8'));
if (args.includes('--prune')) {
  run('pnpm', [...eslintArgs, '--prune-suppressions']);
  // ESLint only prunes files it lints, so drop entries for deleted files here.
  const kept = Object.entries(readSuppressions()).filter(([file]) =>
    existsSync(file),
  );
  writeFileSync(
    SUPPRESSIONS,
    `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`,
  );
}
const lint = run('pnpm', eslintArgs);
const stale = Object.keys(readSuppressions()).filter(
  (file) => !existsSync(file),
);
if (lint === 2 || stale.length)
  failures.push(
    'Inherited debt was fixed; run `pnpm check:structure --prune` to shrink the baseline.',
  );
else if (lint !== 0)
  failures.push(
    'New structural violations (listed above). Fix the code; never edit controls to pass.',
  );

// 3. Unused production exports in enforced packages.
const knip = [
  'exec',
  'knip',
  '--production',
  '--include-entry-exports',
  '--no-progress',
];
if (run('pnpm', [...knip, ...KNIP_ENFORCED.flatMap((p) => ['-W', p])]) !== 0)
  failures.push(
    'Unused production exports in an enforced package (listed above).',
  );

// 4. For review: how existing violations in changed files changed size (not blocking).
const eslint = new ESLint({ overrideConfigFile: CONFIG });
const shape = (m) => `${m.ruleId}: ${m.message.replace(/\d+/g, '#')}`;
const messages = (results) =>
  results.flatMap((r) => r.messages.filter((m) => m.ruleId));
for (const file of git(
  'diff',
  '--name-only',
  '--diff-filter=M',
  base,
  '--',
  '*.ts',
  '*.tsx',
)
  .split('\n')
  .filter(Boolean)) {
  if (!(await eslint.calculateConfigForFile(file))) continue;
  const before = messages(
    await eslint.lintText(atBase(file) ?? '', { filePath: file }),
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

if (failures.length) {
  console.error(
    `\ncheck:structure FAILED against ${target} (${base.slice(0, 9)}):\n- ${failures.join('\n- ')}`,
  );
  process.exit(1);
}
console.log(
  `\ncheck:structure passed against ${target} (${base.slice(0, 9)}).`,
);
