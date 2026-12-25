// Regression witness for the structure gate's control authority (owner exception 2026-12-09), run
// when the gate or its controls change: pnpm exec vitest run --project=integration check-structure
// Only the control check is exercised: a stub `pnpm` fails the later lint and Knip steps, and
// stops pnpm from installing into the fixture. A fixture can give the stub a Knip JSON report.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { ESLint } from 'eslint';
import { afterAll, describe, onTestFinished, test } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const GATE = join(ROOT, 'scripts/repo-tools/check-structure.mjs');
// Passing the control check means reaching the lint step, which the stub `pnpm` fails.
const PAST_CONTROLS = /New structural violations|Inherited debt was fixed/;
const UNAUTHORIZED = /changed without an authorized tooling issue/;

const STUB = mkdtempSync(join(tmpdir(), 'check-structure-bin-'));
writeFileSync(
  join(STUB, 'pnpm'),
  '#!/bin/sh\ncase "$*" in *"--reporter json"*) [ -n "$KNIP_JSON" ] && printf %s "$KNIP_JSON" && exit 0;; esac\nexit 1\n',
);
chmodSync(join(STUB, 'pnpm'), 0o755);
afterAll(() => {
  rmSync(STUB, { recursive: true, force: true });
});

const SCRIPTS = {
  'check:structure': 'node gate.mjs',
  lint: 'eslint .',
  'lint:root': 'eslint a',
};
const manifest = (scripts: Readonly<Record<string, string>>): string =>
  JSON.stringify({
    scripts,
    packageManager: 'pnpm@11.0.0',
    devDependencies: {
      eslint: '10.10.0',
      typescript: 'catalog:',
      zod: '4.0.0',
    },
  });
const STRICT = {
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noImplicitOverride: true,
};
const SHARED = 'packages/foundation/config/typescript/base.json';
// A workspace configuration; with no sources yet TypeScript reports "no inputs", which is allowed.
const tsconfig = (options: object, base = `../${SHARED}`): string =>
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
// Code-check controls the gate protects as whole files (one of each kind).
const CONTROLS = [
  'eslint.config.mjs',
  'eslint.server.config.mjs',
  '.dependency-cruiser.cjs',
  '.github/workflows/code.yml',
  'turbo.json',
];
const BASELINE = 'eslint-suppressions.json';
const INHERITED = 'knip-inherited.json';
const WORKSPACE = 'pnpm-workspace.yaml';
const suppressions = (count: number): string =>
  JSON.stringify({ 'a.ts': { complexity: { count } } });

/**
 * A repository on `main` with every control, three suppressed violations and, unless `inherited`
 * says otherwise, an empty Knip allowance. Null leaves the allowance out.
 */
function fixture({
  inherited = [],
}: { inherited?: readonly string[] | null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-structure-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const read = (path: string): string => readFileSync(join(dir, path), 'utf8');
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const edit = (path: string, from: string, to: string): void => {
    assert.ok(read(path).includes(from), `${path} has no ${from}`);
    write(path, read(path).replace(from, to));
  };
  const suppress = (count: number): void => {
    write(BASELINE, suppressions(count));
  };
  const inherit = (list: readonly string[]): void => {
    write(INHERITED, `${JSON.stringify(list)}\n`);
  };
  let knipReport = '';
  const knip = (report: unknown): void => {
    knipReport = JSON.stringify(report);
  };
  /** Everything the gate prints when it compares the working tree with `main`. */
  const gate = (...args: string[]): string => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [GATE, '--target', 'main', ...args],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${STUB}${delimiter}${process.env.PATH ?? ''}`,
          KNIP_JSON: knipReport,
        },
      },
    );
    return stdout + stderr;
  };
  /** The same, with the control changes of a reviewed revision declared. */
  const gateAuthorizedBy = (revision: string): string =>
    gate('--allow-control-change', revision);

  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'gate@example.invalid');
  git('config', 'user.name', 'gate');
  write('eslint.quality.config.mjs', 'export default [];\n');
  write('knip.json', '{}\n');
  write('eslint.code-suppressions.json', '{}\n');
  write('package.json', manifest(SCRIPTS));
  write(
    WORKSPACE,
    'packages:\n  - pkg\ncatalog:\n  typescript: 5.9.3\n  zod: 4.0.0\n',
  );
  write('pnpm-lock.yaml', LOCK);
  for (const control of CONTROLS) {
    write(control, '{}\n');
  }
  write(SHARED, JSON.stringify({ compilerOptions: STRICT }));
  write('pkg/tsconfig.json', tsconfig({ outDir: 'dist' }));
  write('pkg/src/index.ts', 'export {};\n');
  suppress(3);
  if (inherited) {
    inherit(inherited);
  }
  git('add', '-A');
  git('commit', '-qm', 'base');
  return {
    dir,
    edit,
    gate,
    gateAuthorizedBy,
    git,
    inherit,
    knip,
    read,
    suppress,
    write,
  };
}
type Fixture = ReturnType<typeof fixture>;

/** A tooling issue reviewed at the returned revision, then squash-merged onto main as the work tree. */
function squashMerge(
  f: Fixture,
  edit = () => {
    f.suppress(2);
  },
): string {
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
/** The same, after main has pruned its own allowance since the review. */
function mergeAfterPrune(f: Fixture, prune: () => void): string {
  const reviewed = squashMerge(f, () => {
    // The tooling issue changes no allowance.
  });
  f.git('reset', '-q', '--hard');
  prune();
  f.git('commit', '-qam', 'prune');
  f.git('merge', '-q', '--squash', 'tooling');
  return reviewed;
}

describe('control changes without authorization', () => {
  test('refuses an unauthorized control change before --prune writes', () => {
    const f = fixture();
    f.write('knip.json', '{"ignore":["**"]}\n');
    assert.match(f.gate('--prune'), UNAUTHORIZED);
    assert.equal(f.read(BASELINE), suppressions(3));
  });

  test('refuses suppression growth', () => {
    const f = fixture();
    f.suppress(4);
    assert.match(f.gate(), /eslint-suppressions.json grew/);
  });

  test.each([
    ['ESLint', 'version: 10.10.0', 'version: 10.9.0'],
    ['Turborepo', 'version: 2.10.13', 'version: 2.10.12'],
    [
      'TypeScript',
      'specifier: 5.9.3\n      version: 5.9.3',
      'specifier: 5.8.0\n      version: 5.8.0',
    ],
  ])('refuses a changed resolution of %s', (_, from, to) => {
    const f = fixture();
    f.edit('pnpm-lock.yaml', from, to);
    assert.match(f.gate(), /quality tool resolution/);
  });

  test('refuses a changed tool version in the catalog', () => {
    const f = fixture();
    f.edit(WORKSPACE, '5.9.3', '5.8.0');
    assert.match(f.gate(), /quality tool declarations/);
  });

  test.each([
    'eslint',
    'eslint@10.10.0',
    'eslint@>=10',
    'parent>eslint@>=10',
    'parent@>=1>eslint@<11',
    'eslint>minimatch',
    '@eslint/js@^9',
  ])('refuses an override that selects a tool by %s', (selector) => {
    const f = fixture();
    f.write(
      WORKSPACE,
      `${f.read(WORKSPACE)}overrides:\n  '${selector}': 1.0.0\n`,
    );
    assert.match(f.gate(), /quality tool declarations/);
  });

  test.each([...CONTROLS, SHARED])('refuses a change of %s', (control) => {
    const f = fixture();
    f.write(control, '{"weakened":true}\n');
    assert.match(
      f.gate(),
      new RegExp(`authorized tooling issue:[\\s\\S]*${control}`),
    );
  });

  test.each([
    ['test:unit', 'echo ok'],
    ['lint', 'eslint . --quiet'],
    ['lint:root', 'eslint a --quiet'],
  ])('refuses a change of the %s script', (name, script) => {
    const f = fixture();
    f.write('package.json', manifest({ ...SCRIPTS, [name]: script }));
    assert.match(f.gate(), new RegExp(`script ${name}\\n`));
  });

  test('refuses a changed order of the workspaces, which is the selection order', () => {
    const f = fixture();
    f.edit(WORKSPACE, '  - pkg\n', '  - other\n  - pkg\n');
    f.git('commit', '-qam', 'two workspaces');
    f.edit(WORKSPACE, '  - other\n  - pkg\n', '  - pkg\n  - other\n');
    assert.match(f.gate(), /pnpm-workspace.yaml packages/);
  });

  test('refuses an entry in the ordinary lint suppression file before --prune writes', () => {
    const f = fixture();
    f.write('eslint.code-suppressions.json', '{"a.ts":{}}\n');
    assert.match(
      f.gate('--prune'),
      /changed without an authorized tooling issue[\s\S]*eslint\.code-suppressions\.json/,
    );
    assert.equal(f.read(BASELINE), suppressions(3));
  });

  test('allows unrelated package.json edits and baseline shrinking', () => {
    const f = fixture();
    f.write('package.json', manifest({ ...SCRIPTS, x: 'y' }));
    f.edit('package.json', '"zod":"4.0.0"', '"zod":"4.1.0","left-pad":"1.3.0"');
    f.write('pnpm-lock.yaml', LOCK.replaceAll('4.0.0', '4.1.0'));
    f.edit(
      WORKSPACE,
      'zod: 4.0.0\n',
      "zod: 4.1.0\ncatalogs:\n  schemas:\n    zod: 4.1.0\noverrides:\n  zod@>=3: 4.1.0\n  eslint-plugin-x>zod: 4.1.0\n  '@types/eslint': 9.0.0\n",
    );
    f.suppress(1);
    assert.match(f.gate(), PAST_CONTROLS);
  });
});

describe('effective compiler settings', () => {
  test('accepts new strict configurations and a solution file', () => {
    const f = fixture();
    f.write('next/tsconfig.json', tsconfig({ module: 'NodeNext' }));
    f.write('tsconfig.json', '{"files":[],"references":[{"path":"./pkg"}]}');
    assert.match(f.gate(), PAST_CONTROLS);
  });

  test.each([
    [
      'exactOptionalPropertyTypes off',
      tsconfig({ exactOptionalPropertyTypes: false }),
    ],
    ['noImplicitAny off', tsconfig({ noImplicitAny: false })],
    ['strictNullChecks off', tsconfig({ strictNullChecks: false })],
    [
      'useUnknownInCatchVariables off',
      tsconfig({ useUnknownInCatchVariables: false }),
    ],
    ['no shared base', JSON.stringify({ compilerOptions: { outDir: 'dist' } })],
  ])('refuses a configuration with %s', (_, weak) => {
    const f = fixture();
    f.write('pkg/tsconfig.json', weak);
    assert.match(
      f.gate('--prune'),
      /Compiler strictness: pkg\/tsconfig.json does not keep/,
    );
  });

  test('refuses a configuration that cannot be resolved', () => {
    const f = fixture();
    f.write('pkg/tsconfig.json', tsconfig({}, '../missing.json'));
    assert.match(f.gate(), /pkg\/tsconfig.json cannot be resolved/);
  });
});

describe('control changes of a reviewed revision', () => {
  test('authorizes a squash merge by the reviewed revision, not ancestry', () => {
    const f = fixture();
    const reviewed = squashMerge(f);
    const { status } = spawnSync(
      'git',
      ['merge-base', '--is-ancestor', reviewed, 'HEAD'],
      { cwd: f.dir },
    );
    assert.equal(status, 1);
    assert.match(f.gate(), UNAUTHORIZED);
    assert.match(
      f.gateAuthorizedBy(reviewed),
      /Authorized control changes, as reviewed at[\s\S]*(New structural violations|Inherited debt was fixed)/,
    );
  });

  test('allows pruning after the review', () => {
    const f = fixture();
    const reviewed = squashMerge(f);
    f.suppress(1);
    assert.match(f.gateAuthorizedBy(reviewed), PAST_CONTROLS);
  });

  test('refuses control edits beyond the reviewed revision', () => {
    const f = fixture();
    const reviewed = squashMerge(f);
    f.write('knip.json', '{"ignore":["**"]}\n');
    assert.match(
      f.gateAuthorizedBy(reviewed),
      /differ from the authorized revision[\s\S]*knip\.json/,
    );
  });

  test('refuses suppressions back above the reviewed baseline', () => {
    const f = fixture();
    const reviewed = squashMerge(f);
    f.suppress(3);
    assert.match(f.gateAuthorizedBy(reviewed), /grew/);
  });

  test('refuses a revision that does not exist', () => {
    const f = fixture();
    squashMerge(f);
    assert.match(f.gateAuthorizedBy('no-such-revision'), /is not a commit/);
  });

  test('authorization never lets suppressions grow', () => {
    const f = fixture();
    const reviewed = squashMerge(f, () => {
      f.suppress(5);
    });
    assert.match(f.gateAuthorizedBy(reviewed), /eslint-suppressions.json grew/);
  });

  test('authorization never adds a suppressed rule', () => {
    const f = fixture();
    const reviewed = squashMerge(f, () => {
      f.write(
        BASELINE,
        JSON.stringify({
          'a.ts': { complexity: { count: 3 }, 'max-depth': { count: 1 } },
        }),
      );
    });
    assert.match(f.gateAuthorizedBy(reviewed), /grew[\s\S]*max-depth/);
  });

  test('authorization never restores suppressions the target pruned after the review', () => {
    const f = fixture();
    const reviewed = mergeAfterPrune(f, () => {
      f.suppress(1);
    });
    f.suppress(3);
    assert.match(f.gateAuthorizedBy(reviewed), /grew/);
  });

  test('authorization never fills the ordinary lint suppression file', () => {
    const f = fixture();
    const reviewed = squashMerge(f, () => {
      f.write('eslint.code-suppressions.json', '{"a.ts":{}}\n');
    });
    assert.match(
      f.gateAuthorizedBy(reviewed),
      /eslint.code-suppressions.json must stay empty/,
    );
  });
});

describe('the Knip allowance', () => {
  const list = ['pkg/a', 'pkg/b'];

  test('refuses an entry the target does not have', () => {
    const f = fixture({ inherited: list });
    f.inherit(['pkg/a', 'pkg/ab']);
    assert.match(f.gate(), /not allowed: pkg\/ab/);
  });

  test('may shrink to nothing', () => {
    const f = fixture({ inherited: list });
    f.inherit([]);
    assert.match(f.gate(), PAST_CONTROLS);
  });

  test.each([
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
  ])('refuses the malformed list %s', (malformed) => {
    const f = fixture({ inherited: list });
    f.write(INHERITED, malformed);
    assert.match(f.gate(), /must be a sorted array of unique workspace/);
  });

  test('refuses a missing list', () => {
    const f = fixture({ inherited: list });
    f.git('rm', '-q', INHERITED);
    assert.match(f.gate(), /knip-inherited.json is missing/);
  });

  test('refuses a malformed list at the target', () => {
    const f = fixture();
    f.write(INHERITED, '{"pkg/a":1}');
    f.git('commit', '-qam', 'malformed target');
    f.inherit(['pkg/a']);
    assert.match(f.gate(), /knip-inherited.json at the target is malformed/);
  });

  test('authorization never restores a retired Knip entry', () => {
    const f = fixture({ inherited: list });
    const reviewed = mergeAfterPrune(f, () => {
      f.inherit(['pkg/a']);
    });
    f.inherit(list);
    assert.match(f.gateAuthorizedBy(reviewed), /not allowed: pkg\/b/);
  });

  test('refuses a first list without authorization, before --prune writes', () => {
    const f = fixture({ inherited: null });
    f.inherit(['pkg/a']);
    assert.match(f.gate('--prune'), /may only shrink; not allowed: pkg\/a/);
    assert.equal(f.read(BASELINE), suppressions(3));
  });

  test('admits a first list only as the reviewed revision has it', () => {
    const f = fixture({ inherited: null });
    const reviewed = squashMerge(f, () => {
      f.inherit(list);
    });
    assert.match(f.gateAuthorizedBy(reviewed), PAST_CONTROLS);
    f.inherit([...list, 'pkg/c']);
    assert.match(f.gateAuthorizedBy(reviewed), /not allowed: pkg\/c/);
  });

  test('refuses an authorized revision without a list', () => {
    const f = fixture({ inherited: null });
    assert.match(
      f.gateAuthorizedBy(squashMerge(f)),
      /missing or malformed at the reviewed revision[\s\S]*knip-inherited.json is missing; an empty allowance is \[\]/,
    );
  });

  test.each<[cause: string, report?: unknown]>([
    ['no report, because the analysis failed'],
    [
      'a category that is no list',
      { issues: [{ file: 'pkg/a/src/index.ts', exports: 'invalid' }] },
    ],
    [
      'a file without a finding',
      { issues: [{ file: 'pkg/a/src/index.ts', exports: [] }] },
    ],
    [
      'an unknown category',
      { issues: [{ file: 'pkg/a/src/index.ts', exportz: [{ name: 'x' }] }] },
    ],
    [
      'a file outside the repository',
      { issues: [{ file: '../pkg/a/x.ts', files: [{ name: 'x' }] }] },
    ],
    ['a finding without a file', { issues: [{ exports: [{ name: 'x' }] }] }],
    ['no issues', { issue: [] }],
  ])('prunes nothing on %s', (_, report) => {
    const f = fixture({ inherited: list });
    if (report !== undefined) {
      f.knip(report);
    }
    assert.match(
      f.gate('--prune'),
      /Knip analysis failed or its report is malformed/,
    );
    assert.equal(f.read(INHERITED), '["pkg/a","pkg/b"]\n');
    assert.equal(f.read(BASELINE), suppressions(3));
  });

  test('prunes only what a valid Knip report shows clean, and only when asked', () => {
    // pkg/a has only an unused file; pkg/b is clean, so only pkg/b leaves the list.
    const f = fixture({ inherited: list });
    const orphan = 'pkg/a/src/orphan.ts';
    f.knip({
      issues: [{ file: orphan, owners: [], files: [{ name: orphan }] }],
    });
    assert.match(f.gate(), /clean or gone: pkg\/b; run/);
    assert.equal(f.read(INHERITED), '["pkg/a","pkg/b"]\n');
    f.gate('--prune');
    assert.deepEqual(JSON.parse(f.read(INHERITED)), ['pkg/a']);
  });
});

describe('a rule that reached code later', () => {
  const violation = (name: string): string =>
    `export function ${name}(a, b) {\n  a(b);\n}\n`;
  const added = /New structural violations in tools, scripts, infra/;

  /** `scripts/` holds one violation in each of two files: functions with two parameters. */
  const laterRule = (): Fixture => {
    const f = fixture();
    f.write(
      'eslint.quality.config.mjs',
      "export default [{ files: ['scripts/**/*.{ts,mjs}'], rules: { 'max-params': ['error', 1] } }];\n",
    );
    f.write('scripts/old.mjs', violation('old'));
    f.write('scripts/edited.ts', violation('one'));
    f.git('add', '-A');
    f.git('commit', '-qm', 'later rule');
    return f;
  };

  test('only reports the existing violations, also in an edited file', () => {
    const f = laterRule();
    f.write('scripts/edited.ts', `// edited\n${violation('one')}`);
    const said = f.gate();
    assert.match(said, /later rules, reported not blocking: 2 /);
    assert.doesNotMatch(said, added);
  });

  test('refuses an added violation of a later rule', () => {
    const f = laterRule();
    f.write('scripts/edited.ts', violation('one') + violation('two'));
    f.write('scripts/new.ts', violation('old'));
    // Git quotes this name in its line output.
    f.write('scripts/né.mjs', violation('old'));
    const said = f.gate();
    assert.match(said, added);
    assert.match(said, /scripts\/edited\.ts max-params: 1 -> 2/);
    assert.match(said, /scripts\/new\.ts max-params: 0 -> 1/);
    assert.match(said, /scripts\/né\.mjs max-params: 0 -> 1/);
    assert.doesNotMatch(said, /scripts\/old\.mjs max-params/);
  });
});

describe('the limits of the structure rules', () => {
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: join(ROOT, 'eslint.quality.config.mjs'),
  });
  /** The rules that refuse `code` as the content of this file of a server package. */
  const refusals = async (file: string, code: string) => {
    const results = await eslint.lintText(code, {
      filePath: join(ROOT, 'packages/domain/admin/src', file),
    });
    return results.flatMap(({ messages }) =>
      messages.map(({ ruleId }) => ruleId),
    );
  };

  test.each([
    ['a.service.ts', 500],
    ['a.rules.ts', 300],
  ])('%s may have %i lines', async (file, limit) => {
    assert.deepEqual(await refusals(file, '//\n'.repeat(limit)), []);
    assert.deepEqual(await refusals(file, '//\n'.repeat(limit + 1)), [
      'max-lines',
    ]);
  });

  const names = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `p${String(index)}`);

  test.each([
    ['a.service.ts', 6],
    ['a.repository.ts', 4],
  ])('the constructor in %s may have %i parameters', async (file, limit) => {
    const constructed = (count: number): string =>
      `export class A { constructor(${names(count)
        .map((name) => `private readonly ${name}: string`)
        .join(', ')}) {} }\n`;
    assert.equal((await refusals(file, constructed(limit))).length, 0);
    assert.equal((await refusals(file, constructed(limit + 1))).length, 1);
  });

  const functions: [kind: string, code: (parameters: string) => string][] = [
    ['method', (p) => `export class A { run(${p}) {} }\n`],
    ['static method', (p) => `export class A { static run(${p}) {} }\n`],
    ['arrow property', (p) => `export class A { run = (${p}) => 1; }\n`],
    ['function', (p) => `export function run(${p}) {}\n`],
    ['function expression', (p) => `export const run = function (${p}) {};\n`],
    [
      'function in a constructor',
      (p) => `export class A { constructor() { const run = (${p}) => 1; } }\n`,
    ],
    ['declared function', (p) => `export declare function run(${p}): void;\n`],
    ['function type', (p) => `export type Run = (${p}) => void;\n`],
  ];
  test.each(functions)('any other %s may have four', async (_, code) => {
    for (const file of ['a.service.ts', 'a.rules.ts']) {
      const four = await refusals(file, code(names(4).join(', ')));
      const five = await refusals(file, code(names(5).join(', ')));
      assert.deepEqual([four.length, five.length], [0, 1], file);
    }
  });
});
