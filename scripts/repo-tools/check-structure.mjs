// Structure gate. Fails on quality-control changes that were not authorized, weakened compiler
// strictness, new structural lint violations, growing inherited-debt allowances and unused
// production code outside the workspaces that inherited it.
// Prints, for review, how existing violations changed size and what is unused in the files
// you touched in inherited workspaces.
//
// Usage: pnpm check:structure [--target <ref>] [--prune] [--allow-control-change <revision>]
//   --target                compare with the merge base of <ref> and HEAD (default origin/main)
//   --prune                 shrink eslint-suppressions.json and knip-inherited.json after
//                           fixing inherited debt
//   --allow-control-change  the reviewed revision of a selected tooling issue; controls
//                           must be exactly as they are there (works after a squash)
// The locked merge runs the target's copy of this script, not the candidate's:
//   git show <target>:scripts/repo-tools/check-structure.mjs | node --input-type=module - --target <target>
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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
// Code outside src that the structure rules reached later. Its existing violations are reported
// and a candidate may not add one: they are compared with the target's own count, never baselined.
const LATER_GLOBS = [
  'tools/**/*.{ts,mts,mjs}',
  'scripts/**/*.{ts,mjs}',
  'infra/**/*.{ts,mjs}',
];
const LATER_RULE = 'sonarjs/cognitive-complexity';
const LATER_FILES = /^(tools|scripts|infra)\//;
// Duplication: jscpd clones of at least this size, in production code.
const CLONE = ['--min-lines', '15', '--min-tokens', '100'];
const CLONE_SKIP =
  /(^|\/)(node_modules|dist|test|tests|fixtures|__tests__|\.next)\/|\.(test|spec)\.|\.d\.ts$|\.stories\./;
// Files that decide what passes. Changing them needs an authorized tooling issue.
const CONTROL_FILES = [
  CONFIG,
  'eslint.code-suppressions.json',
  'knip.json',
  'scripts/repo-tools/check-structure.mjs',
  'scripts/repo-tools/check-coverage.ts',
  '.githooks/pre-push',
  '.github/workflows/structure.yml',
  '.github/workflows/code.yml',
  'eslint.config.mjs',
  'eslint.server.config.mjs',
  '.dependency-cruiser.cjs',
  'packages/foundation/config/typescript',
  'packages/foundation/config/package.json',
  '.prettierrc.json',
  '.prettierignore',
  'turbo.json',
  '.node-version',
  '.npmrc',
];
// Workspaces that still have unused production code. Every other workspace is blocking; the
// list only shrinks.
const INHERITED = 'knip-inherited.json';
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
// NUL-separated: Git quotes unusual names in its line output.
const names = (...a) =>
  git(...a)
    .split('\0')
    .filter(Boolean);
const changedSince = (revision, ...paths) => [
  ...names('diff', '--name-only', '-z', revision, '--', ...paths),
  ...names('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths),
];

// 1. Quality controls. Without authorization they must match the base. With it, they must
// match the reviewed candidate revision exactly. Content, not ancestry: a squash merge does not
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
  'lint:root',
  'lint:deps',
  'format:check',
  'typecheck',
  'typecheck:root',
  'test:unit',
  'test:integration',
  'test:e2e',
  'build',
];
const TOOLS = [
  'eslint',
  '@eslint/js',
  'typescript-eslint',
  '@next/eslint-plugin-next',
  '@tanstack/eslint-plugin-query',
  'eslint-plugin-react-hooks',
  '@eslint-react/eslint-plugin',
  'eslint-plugin-jsx-a11y-x',
  'eslint-plugin-better-tailwindcss',
  'eslint-plugin-testing-library',
  'eslint-plugin-jest-dom',
  'eslint-plugin-playwright',
  'prettier-plugin-tailwindcss',
  'eslint-plugin-n',
  'eslint-plugin-unicorn',
  'eslint-plugin-sonarjs',
  'eslint-plugin-sql',
  '@vitest/eslint-plugin',
  'jscpd',
  'eslint-plugin-import-x',
  '@eslint-community/eslint-plugin-eslint-comments',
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
const compare = (a, b) => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};
// Key order is not meaning: objects compare with sorted keys.
const canonical = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => compare(a, b)))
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
// The Knip allowance: a sorted array of unique workspace directories below the root (two or
// more plain path segments, so no glob, negation, traversal or package name). Undefined when
// the file is absent, null when it is malformed.
const WORKSPACE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)+$/;
const inheritedAt = (revision) => {
  const text = read(revision, INHERITED);
  if (text === undefined) return undefined;
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) &&
      list.every(
        (entry, i) =>
          typeof entry === 'string' &&
          WORKSPACE.test(entry) &&
          (i === 0 || list[i - 1] < entry),
      )
      ? list
      : null;
  } catch {
    return null;
  }
};
// The candidate always has the list ([] when empty). An entry must be on the target's list,
// and with authorization on the reviewed revision's too. A target from before the list existed
// admits only the reviewed list, and only with authorization.
const targetInherited = inheritedAt(base);
const reviewedInherited =
  authorized === undefined ? undefined : inheritedAt(reference);
const candidateInherited = inheritedAt();
let inherited = candidateInherited ?? [];
const candidateProblems = (list) => {
  if (list === undefined)
    return [`${INHERITED} is missing; an empty allowance is [].`];
  if (list === null)
    return [
      `${INHERITED} must be a sorted array of unique workspace directories.`,
    ];
  return [];
};
const inheritedProblems = [
  ...(targetInherited === null
    ? [`${INHERITED} at the target is malformed.`]
    : []),
  ...(authorized !== undefined && !reviewedInherited
    ? [
        `${INHERITED} is missing or malformed at the reviewed revision ${authorized}.`,
      ]
    : []),
  ...candidateProblems(candidateInherited),
];
const unallowed = inheritedProblems.length
  ? []
  : inherited.filter(
      (entry) =>
        (targetInherited === undefined
          ? authorized === undefined
          : !targetInherited.includes(entry)) ||
        (authorized !== undefined && !reviewedInherited.includes(entry)),
    );
// Ordinary lint never inherits debt, even through an authorized change.
const ordinarySuppressions = JSON.parse(
  read(undefined, 'eslint.code-suppressions.json') ?? '{}',
);
// Fail before --prune can write anything.
const refusals = [
  ...(controlChanges.length
    ? [
        `Quality controls ${authorized ? `differ from the authorized revision ${authorized}` : 'changed without an authorized tooling issue'}:\n  ${controlChanges.join('\n  ')}`,
      ]
    : []),
  ...weakCompiler.map((problem) => `Compiler strictness: ${problem}`),
  ...(Object.keys(ordinarySuppressions).length
    ? ['eslint.code-suppressions.json must stay empty.']
    : []),
  ...inheritedProblems,
  ...(unallowed.length
    ? [`${INHERITED} may only shrink; not allowed: ${unallowed.join(', ')}`]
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

const failures = [];
// 2. Unused-code analysis, before anything is pruned. One full Knip run finds which inherited
// workspaces are clean or gone and what is unused in touched files. Its JSON reporter
// (knip 6.53.0) writes one row per file with findings: `file`, optional `owners`, and an array
// per reported category. Anything else is a failed analysis, never a clean workspace.
const CATEGORIES = [
  'binaries',
  'catalog',
  'catalogReferences',
  'cycles',
  'dependencies',
  'devDependencies',
  'duplicates',
  'enumMembers',
  'exports',
  'files',
  'namespaceMembers',
  'nsExports',
  'nsTypes',
  'optionalPeerDependencies',
  'subpaths',
  'types',
  'unlisted',
  'unresolved',
];
const findings = (row) =>
  Object.entries(row).flatMap(([kind, items]) =>
    CATEGORIES.includes(kind)
      ? items.map((item) => `${kind}: ${item.name ?? JSON.stringify(item)}`)
      : [],
  );
const validRow = (row) =>
  row !== null &&
  typeof row === 'object' &&
  typeof row.file === 'string' &&
  /^[^/]/.test(row.file) &&
  !row.file.split('/').includes('..') &&
  Object.entries(row).every(
    ([key, value]) =>
      key === 'file' ||
      ((key === 'owners' || CATEGORIES.includes(key)) &&
        Array.isArray(value) &&
        value.every((item) => item !== null && typeof item === 'object')),
  ) &&
  findings(row).length > 0;
const analysis = spawnSync(
  'pnpm',
  // pnpm's own install check would otherwise print ahead of the report.
  [
    '--reporter=silent',
    ...KNIP,
    '--no-progress',
    '--no-exit-code',
    '--reporter',
    'json',
  ],
  {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
let report;
try {
  report = analysis.status === 0 ? JSON.parse(analysis.stdout) : undefined;
} catch {
  report = undefined;
}
const owner = (file) =>
  inherited.find((workspace) => file.startsWith(`${workspace}/`));
if (!(Array.isArray(report?.issues) && report.issues.every(validRow))) {
  const problem = `Knip analysis failed or its report is malformed; ${INHERITED} is left unchanged (output above).`;
  if (args.includes('--prune')) fail([problem]);
  failures.push(problem);
} else {
  const dirty = new Set(report.issues.map((row) => owner(row.file)));
  const stale = inherited.filter((w) => !dirty.has(w));
  if (stale.length && args.includes('--prune')) {
    inherited = inherited.filter((w) => !stale.includes(w));
    writeFileSync(INHERITED, `${JSON.stringify(inherited, null, 2)}\n`);
  } else if (stale.length)
    failures.push(
      `Inherited Knip workspaces are clean or gone: ${stale.join(', ')}; run \`pnpm check:structure --prune\`.`,
    );
  // For review, not blocking: what is unused in the touched files of inherited workspaces.
  const changed = changedSince(base);
  for (const row of report.issues.filter(
    (r) => owner(r.file) && changed.includes(r.file),
  ))
    console.log(
      `Unused in ${row.file} (inherited, not blocking):\n  ${findings(row).join('\n  ')}`,
    );
}

// 3. Structural lint against the baseline: no new violations, no more per file and rule.
const eslintArgs = [
  'exec',
  'eslint',
  '-c',
  CONFIG,
  '--no-warn-ignored',
  '--quiet',
  '--rule',
  `${LATER_RULE}: off`,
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

// 3b. Rules that reached more code later: existing violations are reported, a candidate may not
// add one. Counts per file and rule are compared with the target's file under the same controls,
// so only a changed file can hold more.
const changedFiles = new Set(changedSince(base));
{
  const later = new ESLint({
    overrideConfigFile: CONFIG,
    errorOnUnmatchedPattern: false,
  });
  const counts = (results) => {
    const byKey = new Map();
    for (const r of results)
      for (const m of r.messages) {
        const file = path.relative(process.cwd(), r.filePath || '');
        if (!m.ruleId || !(LATER_FILES.test(file) || m.ruleId === LATER_RULE))
          continue;
        const key = `${file}\0${m.ruleId}`;
        byKey.set(key, (byKey.get(key) ?? 0) + 1);
      }
    return byKey;
  };
  const now = counts(await later.lintFiles([...SOURCE_GLOBS, ...LATER_GLOBS]));
  const worse = [];
  let reported = 0;
  for (const [key, count] of now) {
    const [file, rule] = key.split('\0');
    reported += count;
    if (!changedFiles.has(file)) continue;
    const text = read(base, file);
    const before =
      text === undefined
        ? 0
        : (counts(await later.lintText(text, { filePath: file })).get(key) ??
          0);
    if (count > before) worse.push(`${file} ${rule}: ${before} -> ${count}`);
  }
  console.log(
    `Existing violations of later rules, reported not blocking: ${reported} (fix them to reduce this).`,
  );
  if (worse.length)
    failures.push(
      `New structural violations in tools, scripts, infra or cognitive complexity:\n  ${worse.join('\n  ')}`,
    );
}

// 3c. Duplication: existing clones are reported, a clone whose text the target did not hold in a
// changed file is new and refused.
{
  const out = mkdtempSync(path.join(tmpdir(), 'jscpd-'));
  const status = run('pnpm', [
    'exec',
    'jscpd',
    ...CLONE,
    '--reporters',
    'json',
    '--output',
    out,
    '--format',
    'typescript,javascript,tsx',
    'apps',
    'packages',
    'tools',
    'scripts',
    'infra',
  ]);
  const squash = (text) => text.replace(/\s+/g, ' ');
  const clones = (() => {
    try {
      return JSON.parse(
        readFileSync(path.join(out, 'jscpd-report.json'), 'utf8'),
      ).duplicates;
    } catch {
      return undefined;
    }
  })();
  rmSync(out, { recursive: true, force: true });
  if (status !== 0 || clones === undefined)
    failures.push('Duplication analysis (jscpd) failed.');
  else {
    const own = clones.filter(
      (c) =>
        !CLONE_SKIP.test(c.firstFile.name) &&
        !CLONE_SKIP.test(c.secondFile.name),
    );
    // A clone is new when a changed file holds its fragment more often than the target's version
    // did: a copy into another file and a copy within one file both raise the count.
    const occurrences = (text, fragment) => text.split(fragment).length - 1;
    const added = own.filter((c) =>
      [c.firstFile, c.secondFile].some((f) => {
        if (!changedFiles.has(f.name)) return false;
        const fragment = squash(c.fragment);
        return (
          occurrences(squash(readFileSync(f.name, 'utf8')), fragment) >
          occurrences(squash(read(base, f.name) ?? ''), fragment)
        );
      }),
    );
    console.log(
      `Existing clones, reported not blocking: ${own.length} (${added.length} new).`,
    );
    if (added.length)
      failures.push(
        `New duplicated code (${CLONE[1]}+ lines):\n  ${added
          .map(
            (c) =>
              `${c.firstFile.name}:${c.firstFile.start}-${c.firstFile.end} = ${c.secondFile.name}:${c.secondFile.start}-${c.secondFile.end}`,
          )
          .join('\n  ')}`,
      );
  }
}

// 4. Unused production code: Knip itself enforces every workspace except the inherited ones,
// which stay in the analysis, so their imports still count as uses.
if (
  run('pnpm', [
    ...KNIP,
    '--no-progress',
    ...inherited.flatMap((w) => ['-W', `!${w}`]),
  ]) !== 0
)
  failures.push(
    `Unused production code outside ${INHERITED} (listed above). Fix the code; never add an entry.`,
  );

// 5. For review, not blocking.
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
