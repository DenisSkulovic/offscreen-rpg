// Regression witness for the structure gate's control authority (owner exception 2026-12-09).
// Run when the gate or its controls change: node --test scripts/repo-tools/check-structure.integration.mjs
// Only the control check is exercised: a stub `pnpm` fails the later lint and Knip steps, and
// stops pnpm from installing into the fixture. A fixture can give the stub a Knip JSON report.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const GATE = new URL('./check-structure.mjs', import.meta.url).pathname;
// Passing the control check means reaching the lint step, which the stub `pnpm` fails.
const PAST_CONTROLS = /New structural violations|Inherited debt was fixed/;
const STUB = mkdtempSync(join(tmpdir(), 'check-structure-bin-'));
writeFileSync(
  join(STUB, 'pnpm'),
  '#!/bin/sh\ncase "$*" in *"--reporter json"*) [ -n "$KNIP_JSON" ] && printf %s "$KNIP_JSON" && exit 0;; esac\nexit 1\n',
);
chmodSync(join(STUB, 'pnpm'), 0o755);
const env = { ...process.env, PATH: `${STUB}:${process.env.PATH}` };

const SCRIPTS = {
  'check:structure': 'node gate.mjs',
  lint: 'eslint .',
  'lint:root': 'eslint a',
};
const MANIFEST = {
  scripts: SCRIPTS,
  packageManager: 'pnpm@11.0.0',
  devDependencies: { eslint: '10.10.0', typescript: 'catalog:', zod: '4.0.0' },
};
const setScripts = (f, scripts) =>
  f.write('package.json', JSON.stringify({ ...MANIFEST, scripts }));
const STRICT = {
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noImplicitOverride: true,
};
const SHARED = 'packages/foundation/config/typescript/base.json';
// A workspace configuration; with no sources yet TypeScript reports "no inputs", which is allowed.
const tsconfig = (options, base = `../${SHARED}`) =>
  JSON.stringify({ extends: base, compilerOptions: options, include: ['src'] });
const LOCK = `lockfileVersion: '9.0'

catalogs:
  default:
    typescript:
      specifier: 5.9.3
      version: 5.9.3

importers:
  .:
    devDependencies:
      eslint:
        specifier: 10.10.0
        version: 10.10.0
      turbo:
        specifier: 2.10.13
        version: 2.10.13
      typescript:
        specifier: 'catalog:'
        version: 5.9.3
      zod:
        specifier: 4.0.0
        version: 4.0.0
`;

function fixture({ migrated = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-structure-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const suppress = (count) =>
    write(
      'eslint-suppressions.json',
      JSON.stringify({ 'a.ts': { complexity: { count } } }),
    );
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'gate@example.invalid');
  git('config', 'user.name', 'gate');
  write('eslint.quality.config.mjs', 'export default [];\n');
  write('knip.json', '{}\n');
  write('eslint.code-suppressions.json', '{}\n');
  write('package.json', JSON.stringify(MANIFEST));
  write(
    'pnpm-workspace.yaml',
    'packages:\n  - pkg\ncatalog:\n  typescript: 5.9.3\n  zod: 4.0.0\n',
  );
  write('pnpm-lock.yaml', LOCK);
  for (const control of CONTROLS) write(control, '{}\n');
  write(SHARED, JSON.stringify({ compilerOptions: STRICT }));
  write('pkg/tsconfig.json', tsconfig({ outDir: 'dist' }));
  write('pkg/src/index.ts', 'export {};\n');
  suppress(3);
  if (migrated) write('knip-inherited.json', '[]\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  let knipReport;
  const gate = (...args) => {
    const run = spawnSync('node', [GATE, '--target', 'main', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...env,
        ...(knipReport && { KNIP_JSON: knipReport }),
        ...(gate.trace && { GIT_TRACE: gate.trace }),
      },
    });
    return `${run.stdout}${run.stderr}`;
  };
  const read = (path) => readFileSync(join(dir, path), 'utf8');
  const knip = (report) => (knipReport = JSON.stringify(report));
  return { git, write, suppress, gate, read, knip };
}

// Code-check controls the gate protects as whole files (one of each kind).
const CONTROLS = [
  'eslint.config.mjs',
  '.dependency-cruiser.cjs',
  '.github/workflows/code.yml',
  'turbo.json',
];

// A tooling issue reviewed at `reviewed`, then squash-merged onto main as the work tree.
function squashMerge(f, edit = () => f.suppress(2)) {
  f.git('checkout', '-qb', 'tooling');
  f.write('eslint.quality.config.mjs', 'export default [{ rules: {} }];\n');
  edit();
  f.git('add', '-A');
  f.git('commit', '-qm', 'tooling');
  const reviewed = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', 'main');
  f.git('merge', '-q', '--squash', 'tooling');
  return reviewed;
}

test('refuses an unauthorized control change before --prune writes', () => {
  const f = fixture();
  f.write('knip.json', '{"ignore":["**"]}\n');
  const before = f.read('eslint-suppressions.json');
  assert.match(
    f.gate('--prune'),
    /changed without an authorized tooling issue/,
  );
  assert.equal(f.read('eslint-suppressions.json'), before);
});

test('refuses suppression growth and a changed tool resolution', () => {
  const f = fixture();
  f.suppress(4);
  assert.match(f.gate(), /eslint-suppressions.json grew/);
  for (const [from, to] of [
    ['version: 10.10.0', 'version: 10.9.0'],
    ['version: 2.10.13', 'version: 2.10.12'],
    [
      'specifier: 5.9.3\n      version: 5.9.3',
      'specifier: 5.8.0\n      version: 5.8.0',
    ],
  ]) {
    const g = fixture();
    g.write('pnpm-lock.yaml', LOCK.replace(from, to));
    assert.match(g.gate(), /quality tool resolution/);
  }
  const h = fixture();
  h.write(
    'pnpm-workspace.yaml',
    h.read('pnpm-workspace.yaml').replace('5.9.3', '5.8.0'),
  );
  assert.match(h.gate(), /quality tool declarations/);
  for (const selector of [
    'eslint',
    'eslint@10.10.0',
    'eslint@>=10',
    'parent>eslint@>=10',
    'parent@>=1>eslint@<11',
    'eslint>minimatch',
    '@eslint/js@^9',
  ]) {
    const g = fixture();
    g.write(
      'pnpm-workspace.yaml',
      `${g.read('pnpm-workspace.yaml')}overrides:\n  '${selector}': 1.0.0\n`,
    );
    assert.match(g.gate(), /quality tool declarations/, selector);
  }
});

test('refuses code-check, compiler, Turbo and CI script control changes', () => {
  for (const control of [...CONTROLS, SHARED]) {
    const f = fixture();
    f.write(control, '{"weakened":true}\n');
    assert.match(
      f.gate(),
      new RegExp(`authorized tooling issue:[\\s\\S]*${control}`),
    );
  }
  const g = fixture();
  setScripts(g, { ...SCRIPTS, 'test:unit': 'echo ok' });
  assert.match(g.gate(), /script test/);
  const h = fixture(); // workspace order is the declared selection order
  h.write(
    'pnpm-workspace.yaml',
    h.read('pnpm-workspace.yaml').replace('  - pkg\n', '  - other\n  - pkg\n'),
  );
  h.git('commit', '-qam', 'two workspaces');
  h.write(
    'pnpm-workspace.yaml',
    h
      .read('pnpm-workspace.yaml')
      .replace('  - other\n  - pkg\n', '  - pkg\n  - other\n'),
  );
  assert.match(h.gate(), /pnpm-workspace.yaml packages/);
});

test('refuses weaker effective compiler settings and accepts new strict ones', () => {
  const f = fixture();
  f.write('next/tsconfig.json', tsconfig({ module: 'NodeNext' }));
  f.write('tsconfig.json', '{"files":[],"references":[{"path":"./pkg"}]}');
  assert.match(f.gate(), PAST_CONTROLS);
  for (const weak of [
    tsconfig({ exactOptionalPropertyTypes: false }),
    tsconfig({ noImplicitAny: false }),
    tsconfig({ strictNullChecks: false }),
    tsconfig({ useUnknownInCatchVariables: false }),
    JSON.stringify({ compilerOptions: { outDir: 'dist' } }),
  ]) {
    const g = fixture();
    g.write('pkg/tsconfig.json', weak);
    assert.match(
      g.gate('--prune'),
      /Compiler strictness: pkg\/tsconfig.json does not keep/,
    );
  }
  const h = fixture();
  h.write('pkg/tsconfig.json', tsconfig({}, '../missing.json'));
  assert.match(h.gate(), /pkg\/tsconfig.json cannot be resolved/);
});

test('refuses changes to the ordinary lint suppression file and commands', () => {
  const f = fixture();
  f.write('eslint.code-suppressions.json', '{"a.ts":{}}\n');
  const before = f.read('eslint-suppressions.json');
  assert.match(
    f.gate('--prune'),
    /changed without an authorized tooling issue[\s\S]*eslint\.code-suppressions\.json/,
  );
  assert.equal(f.read('eslint-suppressions.json'), before);
  for (const name of ['lint', 'lint:root']) {
    const g = fixture();
    setScripts(g, { ...SCRIPTS, [name]: `${SCRIPTS[name]} --quiet` });
    assert.match(g.gate(), new RegExp(`script ${name}\\n`));
  }
});

test('allows unrelated package.json edits and baseline shrinking', () => {
  const f = fixture();
  setScripts(f, { ...SCRIPTS, x: 'y' });
  f.write(
    'package.json',
    f
      .read('package.json')
      .replace('"zod":"4.0.0"', '"zod":"4.1.0","left-pad":"1.3.0"'),
  );
  f.write('pnpm-lock.yaml', LOCK.replace(/4\.0\.0/g, '4.1.0'));
  f.write(
    'pnpm-workspace.yaml',
    f.read('pnpm-workspace.yaml').replace('zod: 4.0.0', 'zod: 4.1.0'),
  );
  f.write(
    'pnpm-workspace.yaml',
    `${f.read('pnpm-workspace.yaml')}catalogs:\n  schemas:\n    zod: 4.1.0\noverrides:\n  zod@>=3: 4.1.0\n  eslint-plugin-x>zod: 4.1.0\n  '@types/eslint': 9.0.0\n`,
  );
  f.suppress(1);
  assert.match(f.gate(), PAST_CONTROLS);
});

test('authorizes a squash merge by the reviewed revision, not ancestry', () => {
  const f = fixture();
  const reviewed = squashMerge(f);
  assert.notEqual(
    spawnSync('git', ['merge-base', '--is-ancestor', reviewed, 'HEAD'], {
      cwd: f.git('rev-parse', '--show-toplevel'),
    }).status,
    0,
  );
  assert.match(f.gate(), /changed without an authorized tooling issue/);
  assert.match(
    f.gate('--allow-control-change', reviewed),
    /Authorized control changes, as reviewed at[\s\S]*(New structural violations|Inherited debt was fixed)/,
  );
  f.suppress(1); // later pruning stays allowed
  assert.match(f.gate('--allow-control-change', reviewed), PAST_CONTROLS);
});

test('refuses control edits beyond the reviewed revision', () => {
  const f = fixture();
  const reviewed = squashMerge(f);
  f.write('knip.json', '{"ignore":["**"]}\n');
  assert.match(
    f.gate('--allow-control-change', reviewed),
    /differ from the authorized revision[\s\S]*knip\.json/,
  );
  f.write('knip.json', '{}\n');
  f.suppress(3); // back above the reviewed baseline
  assert.match(f.gate('--allow-control-change', reviewed), /grew/);
  assert.match(
    f.gate('--allow-control-change', 'no-such-revision'),
    /is not a commit/,
  );
});

test('authorization never lets structural or ordinary suppressions grow', () => {
  const grows = fixture();
  assert.match(
    grows.gate(
      '--allow-control-change',
      squashMerge(grows, () => grows.suppress(5)),
    ),
    /eslint-suppressions.json grew/,
  );
  const newRule = fixture();
  const reviewed = squashMerge(newRule, () =>
    newRule.write(
      'eslint-suppressions.json',
      JSON.stringify({
        'a.ts': { complexity: { count: 3 }, 'max-depth': { count: 1 } },
      }),
    ),
  );
  assert.match(
    newRule.gate('--allow-control-change', reviewed),
    /grew[\s\S]*max-depth/,
  );
  // The target pruned after review; the reviewed count may not come back.
  const pruned = fixture();
  const old = squashMerge(pruned, () => {
    void 0;
  });
  pruned.git('reset', '-q', '--hard');
  pruned.suppress(1);
  pruned.git('commit', '-qam', 'prune');
  pruned.git('merge', '-q', '--squash', 'tooling');
  pruned.suppress(3);
  assert.match(pruned.gate('--allow-control-change', old), /grew/);
  const ordinary = fixture();
  assert.match(
    ordinary.gate(
      '--allow-control-change',
      squashMerge(ordinary, () =>
        ordinary.write('eslint.code-suppressions.json', '{"a.ts":{}}\n'),
      ),
    ),
    /eslint.code-suppressions.json must stay empty/,
  );
});

const inherit = (f, list) =>
  f.write('knip-inherited.json', `${JSON.stringify(list)}\n`);
// A target whose list is already ['pkg/a', 'pkg/b'].
const migrated = () => {
  const f = fixture();
  inherit(f, ['pkg/a', 'pkg/b']);
  f.git('commit', '-qam', 'inherited');
  return f;
};

test('admits a Knip allowance only from the exact reviewed migration', () => {
  const f = fixture({ migrated: false });
  inherit(f, ['pkg/a']);
  const before = f.read('eslint-suppressions.json');
  assert.match(f.gate('--prune'), /may only shrink; not allowed: pkg\/a/);
  assert.equal(f.read('eslint-suppressions.json'), before);
  const g = fixture({ migrated: false });
  const reviewed = squashMerge(g, () => inherit(g, ['pkg/a', 'pkg/b']));
  assert.match(g.gate('--allow-control-change', reviewed), PAST_CONTROLS);
  inherit(g, ['pkg/a', 'pkg/b', 'pkg/c']);
  assert.match(
    g.gate('--allow-control-change', reviewed),
    /not allowed: pkg\/c/,
  );
  const h = fixture({ migrated: false });
  assert.match(
    h.gate('--allow-control-change', squashMerge(h)),
    /missing or malformed at the reviewed revision[\s\S]*knip-inherited.json is missing; an empty allowance is \[\]/,
  );
});

test('lets the Knip allowance only shrink and refuses malformed or missing lists', () => {
  const f = migrated();
  inherit(f, ['pkg/a', 'pkg/ab']);
  assert.match(f.gate(), /not allowed: pkg\/ab/);
  inherit(f, []);
  assert.match(f.gate(), PAST_CONTROLS);
  for (const bad of [
    '["pkg/b","pkg/a"]',
    '["pkg/a","pkg/a"]',
    '["pkg/*"]',
    '["!pkg/a"]',
    '["../pkg/a"]',
    '["pkg/../a"]',
    '["pkg"]',
    '["pkg/a/"]',
    '[1]',
    '{}',
    'not json',
  ]) {
    f.write('knip-inherited.json', bad);
    assert.match(f.gate(), /must be a sorted array of unique workspace/, bad);
  }
  const g = migrated();
  g.git('rm', '-q', 'knip-inherited.json');
  assert.match(g.gate(), /knip-inherited.json is missing/);
  const h = fixture();
  h.write('knip-inherited.json', '{"pkg/a":1}');
  h.git('commit', '-qam', 'malformed target');
  inherit(h, ['pkg/a']);
  assert.match(h.gate(), /knip-inherited.json at the target is malformed/);
});

test('authorization never restores a retired Knip entry', () => {
  const f = migrated();
  const reviewed = squashMerge(f, () => {
    void 0;
  });
  f.git('reset', '-q', '--hard');
  inherit(f, ['pkg/a']);
  f.git('commit', '-qam', 'prune');
  f.git('merge', '-q', '--squash', 'tooling');
  inherit(f, ['pkg/a', 'pkg/b']);
  assert.match(
    f.gate('--allow-control-change', reviewed),
    /not allowed: pkg\/b/,
  );
});

test('prunes only what a valid Knip report shows clean, and nothing on a bad report', () => {
  const unchanged = (f) => {
    assert.equal(f.read('knip-inherited.json'), '["pkg/a","pkg/b"]\n');
    assert.equal(
      f.read('eslint-suppressions.json'),
      JSON.stringify({ 'a.ts': { complexity: { count: 3 } } }),
    );
  };
  for (const report of [
    undefined, // the stub fails the analysis
    { issues: [{ file: 'pkg/a/src/index.ts', exports: 'invalid' }] },
    { issues: [{ file: 'pkg/a/src/index.ts', exports: [] }] },
    { issues: [{ file: 'pkg/a/src/index.ts', exportz: [{ name: 'x' }] }] },
    { issues: [{ file: '../pkg/a/x.ts', files: [{ name: 'x' }] }] },
    { issues: [{ exports: [{ name: 'x' }] }] },
    { issue: [] },
  ]) {
    const f = migrated();
    if (report) f.knip(report);
    assert.match(
      f.gate('--prune'),
      /Knip analysis failed or its report is malformed/,
    );
    unchanged(f);
  }
  // pkg/a has only an unused file; pkg/b is clean, so only pkg/b leaves the list.
  const g = migrated();
  g.knip({
    issues: [
      {
        file: 'pkg/a/src/orphan.ts',
        owners: [],
        files: [{ name: 'pkg/a/src/orphan.ts' }],
      },
    ],
  });
  assert.match(g.gate(), /clean or gone: pkg\/b; run/);
  assert.equal(g.read('knip-inherited.json'), '["pkg/a","pkg/b"]\n');
  g.gate('--prune');
  assert.deepEqual(JSON.parse(g.read('knip-inherited.json')), ['pkg/a']);
});

// Code a rule reached later: `scripts/` holds one violation per function with two parameters.
function laterRule() {
  const f = fixture();
  f.write(
    'eslint.quality.config.mjs',
    "export default [{ files: ['scripts/**/*.mjs'], rules: { 'max-params': ['error', 1] } }];\n",
  );
  f.write('scripts/old.mjs', 'export function old(a, b) {\n  a(b);\n}\n');
  f.write('scripts/edited.mjs', 'export function one(a, b) {\n  a(b);\n}\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'later rule');
  return f;
}
const ADDED = /New structural violations in tools, scripts, infra/;

test('refuses an added violation of a later rule and only reports the existing ones', () => {
  const f = laterRule();
  f.write('scripts/edited.mjs', `// edited\n${f.read('scripts/edited.mjs')}`);
  const same = f.gate();
  assert.match(same, /later rules, reported not blocking: 2 /);
  assert.doesNotMatch(same, ADDED);
  f.write(
    'scripts/edited.mjs',
    `${f.read('scripts/edited.mjs')}export function two(a, b) {\n  a(b);\n}\n`,
  );
  f.write('scripts/new.mjs', f.read('scripts/old.mjs'));
  // Git quotes this name in its line output.
  f.write('scripts/né.mjs', f.read('scripts/old.mjs'));
  const more = f.gate();
  assert.match(more, ADDED);
  assert.match(more, /scripts\/edited\.mjs max-params: 1 -> 2/);
  assert.match(more, /scripts\/new\.mjs max-params: 0 -> 1/);
  assert.match(more, /scripts\/né\.mjs max-params: 0 -> 1/);
  assert.doesNotMatch(more, /scripts\/old\.mjs max-params/);
});

test("compares only changed files with the target's version", () => {
  const f = laterRule();
  f.write('scripts/edited.mjs', `// edited\n${f.read('scripts/edited.mjs')}`);
  const trace = join(mkdtempSync(join(tmpdir(), 'gate-trace-')), 'git');
  f.gate.trace = trace;
  f.gate();
  const read = readFileSync(trace, 'utf8');
  assert.match(read, /show [0-9a-f]+:scripts\/edited\.mjs/);
  assert.doesNotMatch(read, /show [0-9a-f]+:scripts\/old\.mjs/);
});

test('a service file may have 500 lines and any other file 300', async () => {
  const root = new URL('../..', import.meta.url).pathname;
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: join(root, 'eslint.quality.config.mjs'),
  });
  const isRefused = async (file, lines) => {
    const [{ messages }] = await eslint.lintText('//\n'.repeat(lines), {
      filePath: join(root, 'packages/domain/admin/src', file),
    });
    return messages.some(({ ruleId }) => ruleId === 'max-lines');
  };
  assert.equal(await isRefused('a.service.ts', 500), false);
  assert.equal(await isRefused('a.service.ts', 501), true);
  assert.equal(await isRefused('a.rules.ts', 300), false);
  assert.equal(await isRefused('a.rules.ts', 301), true);
});

test("a service's constructor may have six parameters and every other function four", async () => {
  const root = new URL('../..', import.meta.url).pathname;
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: join(root, 'eslint.quality.config.mjs'),
  });
  const refusals = async (file, code) => {
    const [{ messages }] = await eslint.lintText(code, {
      filePath: join(root, 'packages/domain/admin/src', file),
    });
    return messages.length;
  };
  const names = (count) =>
    Array.from({ length: count }, (_, index) => `p${index}`).join(', ');
  const constructed = (count) =>
    `export class A { constructor(${names(count)
      .split(', ')
      .map((name) => `private readonly ${name}: string`)
      .join(', ')}) {} }\n`;
  const others = (count) => [
    `export class A { run(${names(count)}) {} }\n`,
    `export class A { static run(${names(count)}) {} }\n`,
    `export class A { run = (${names(count)}) => 1; }\n`,
    `export function run(${names(count)}) {}\n`,
    `export const run = function (${names(count)}) {};\n`,
    `export class A { constructor() { const run = (${names(count)}) => 1; } }\n`,
    `export declare function run(${names(count)}): void;\n`,
    `export type Run = (${names(count)}) => void;\n`,
  ];
  assert.equal(await refusals('a.service.ts', constructed(6)), 0);
  assert.equal(await refusals('a.service.ts', constructed(7)), 1);
  assert.equal(await refusals('a.repository.ts', constructed(4)), 0);
  assert.equal(await refusals('a.repository.ts', constructed(5)), 1);
  for (const file of ['a.service.ts', 'a.rules.ts']) {
    for (const code of others(4)) assert.equal(await refusals(file, code), 0);
    for (const code of others(5))
      assert.equal(await refusals(file, code), 1, `${file}: ${code}`);
  }
});
