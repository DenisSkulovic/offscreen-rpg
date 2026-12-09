// Structure gate. Fails on quality-control changes that were not authorized, weakened compiler
// strictness, new structural lint violations, a growing suppression baseline and unused exports
// in enforced packages.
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
import ts from 'typescript';
import { parse } from 'yaml';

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
  '.github/workflows/code.yml',
  'eslint.config.mjs',
  '.dependency-cruiser.cjs',
  'packages/foundation/config/typescript',
  'packages/foundation/config/package.json',
  '.prettierrc.json',
  '.prettierignore',
  'turbo.json',
  '.node-version',
  '.npmrc',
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
// Controls inside mixed-purpose files: the root scripts CI and the gate run, the pinned package
// manager and Node range, the workspace globs, and how the quality tools are declared, pinned,
// overridden, patched and resolved. Unrelated dependency edits do not change this projection.
// It keeps the tools from changing silently; it is not a supply-chain guarantee.
const PROTECTED_SCRIPTS = [
  'check:structure',
  'lint',
  'lint:typed',
  'lint:web',
  'lint:deps',
  'format:check',
  'typecheck',
  'test',
  'build',
  'test:db',
  'test:auth',
];
const TOOLS = [
  'eslint',
  '@eslint/js',
  'typescript-eslint',
  '@next/eslint-plugin-next',
  '@tanstack/eslint-plugin-query',
  'eslint-plugin-react-hooks',
  'globals',
  'knip',
  'dependency-cruiser',
  'prettier',
  'typescript',
  'turbo',
  'yaml',
];
// A pnpm selector names packages joined by `>`, each optionally `@<range>`: `eslint`,
// `eslint@>=10`, `a>eslint@<10`, `eslint>minimatch`. A range may itself contain `>`, so a tool
// is matched where a package name can start and end, never by splitting. A tool's own
// dependency overrides count too: they change how the tool runs.
const TOOL_SELECTOR = new RegExp(
  `(?:^|>)(?:${TOOLS.map(RegExp.escape).join('|')})(?:@|>|$)`,
);
const tools = (record) =>
  Object.fromEntries(
    Object.entries(record ?? {}).filter(([n]) => TOOL_SELECTOR.test(n)),
  );
// Named catalogs that pin no tool are left out, so a new unrelated catalog is no control.
const toolCatalogs = (catalogs) =>
  Object.fromEntries(
    Object.entries(catalogs ?? {})
      .map(([name, c]) => [name, tools(c)])
      .filter(([, pinned]) => Object.keys(pinned).length),
  );
const dependencies = (m) => ({
  dependencies: tools(m?.dependencies),
  devDependencies: tools(m?.devDependencies),
  optionalDependencies: tools(m?.optionalDependencies),
});
// Key order is not meaning: objects compare with sorted keys.
const canonical = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
const settings = (revision) => {
  const manifest = JSON.parse(read(revision, 'package.json') ?? '{}');
  const workspace = parse(read(revision, 'pnpm-workspace.yaml') ?? '') ?? {};
  const lock = parse(read(revision, 'pnpm-lock.yaml') ?? '') ?? {};
  return {
    ...Object.fromEntries(
      PROTECTED_SCRIPTS.map((name) => [
        `package.json script ${name}`,
        manifest.scripts?.[name],
      ]),
    ),
    'package.json packageManager and engines': [
      manifest.packageManager,
      manifest.engines,
    ],
    'pnpm-workspace.yaml packages': workspace.packages,
    'quality tool declarations (package.json, pnpm-workspace.yaml)': {
      ...dependencies(manifest),
      overrides: tools(manifest.pnpm?.overrides),
      patches: tools(manifest.pnpm?.patchedDependencies),
      catalog: tools(workspace.catalog),
      catalogs: toolCatalogs(workspace.catalogs),
      workspaceOverrides: tools(workspace.overrides),
      workspacePatches: tools(workspace.patchedDependencies),
    },
    'quality tool resolution (pnpm-lock.yaml)': {
      ...dependencies(lock.importers?.['.']),
      catalogs: toolCatalogs(lock.catalogs),
      overrides: tools(lock.overrides),
      patches: tools(lock.patchedDependencies),
    },
  };
};
const settingsChanged = (from, to = settings()) => {
  const before = settings(from);
  return Object.keys(to).filter(
    (key) => canonical(before[key]) !== canonical(to[key]),
  );
};
const controlChanges = [
  ...changedSince(reference, ...CONTROL_FILES),
  ...settingsChanged(reference),
];

// Effective compiler strictness, as TypeScript resolves each configuration through `extends`.
// Every member of TypeScript's own strict family (`strict` or its individual override wins)
// plus three stricter checks. Applies to every tsconfig, new ones included; a conventional one
// inherits it unchanged. One that compiles nothing (a solution file, or no sources yet) must
// still resolve.
const STRICT_FAMILY = ts.optionDeclarations.filter((o) => o.strictFlag);
const STRICTER = [
  'noUncheckedIndexedAccess',
  'exactOptionalPropertyTypes',
  'noImplicitOverride',
];
const NO_INPUTS = 18003; // a configuration whose globs match no files yet
const weakCompiler = lines(
  git(
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    '*tsconfig*.json',
  ),
)
  .filter((file) => existsSync(file))
  .flatMap((file) => {
    const errors = [];
    const parsed = ts.getParsedCommandLineOfConfigFile(
      file,
      {},
      { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => errors.push(d) },
    );
    errors.push(...(parsed?.errors ?? []).filter((d) => d.code !== NO_INPUTS));
    if (errors.length)
      return [
        `${file} cannot be resolved: ${ts.flattenDiagnosticMessageText(errors[0].messageText, ' ')}`,
      ];
    if (!parsed.fileNames.length) return [];
    const weak = [
      ...STRICT_FAMILY.filter(
        (o) => !ts.getStrictOptionValue(parsed.options, o.name),
      ).map((o) => o.name),
      ...STRICTER.filter((flag) => parsed.options[flag] !== true),
    ];
    return weak.length ? [`${file} does not keep ${weak.join(', ')}`] : [];
  });

const suppressionsAt = (revision) =>
  JSON.parse(read(revision, SUPPRESSIONS) ?? '{}');
// Inherited debt only shrinks: no file/rule count may exceed the target's, and with
// authorization not the reviewed revision's either. A missing entry allows zero.
const targetBaseline = suppressionsAt(base);
const reviewedBaseline =
  authorized === undefined ? undefined : suppressionsAt(reference);
const allowance = (file, rule) =>
  Math.min(
    targetBaseline[file]?.[rule]?.count ?? 0,
    reviewedBaseline ? (reviewedBaseline[file]?.[rule]?.count ?? 0) : Infinity,
  );
const grown = Object.entries(suppressionsAt()).flatMap(([file, rules]) =>
  Object.entries(rules)
    .filter(([rule, { count }]) => count > allowance(file, rule))
    .map(([rule]) => `${file} ${rule}`),
);
if (grown.length)
  controlChanges.push(
    `${SUPPRESSIONS} grew for ${grown.length} file/rule pairs, e.g. ${grown.slice(0, 3).join(', ')}`,
  );
// Ordinary lint never inherits debt, even through an authorized change.
const ordinarySuppressions = JSON.parse(
  read(undefined, 'eslint.code-suppressions.json') ?? '{}',
);
// Fail before --prune can write anything.
const refusals = [
  ...(controlChanges.length
    ? [
        `Quality controls ${authorized ? `differ from the authorized revision ${authorized}` : 'changed without an authorized tooling Change'}:\n  ${controlChanges.join('\n  ')}`,
      ]
    : []),
  ...weakCompiler.map((problem) => `Compiler strictness: ${problem}`),
  ...(Object.keys(ordinarySuppressions).length
    ? ['eslint.code-suppressions.json must stay empty.']
    : []),
];
if (refusals.length) fail(refusals);
if (authorized)
  console.log(
    `Authorized control changes, as reviewed at ${authorized}:\n  ${[
      ...changedSince(base, ...CONTROL_FILES),
      ...settingsChanged(base),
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
