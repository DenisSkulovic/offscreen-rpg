// Dependency-rule fixtures (MONO-D01-05). Each test builds a temp pnpm workspace that mirrors the
// repository layout, installs it offline, runs the repository's depcruise with the unchanged
// production config and asserts the rule name and resolved `to` path.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'dependency-rules-fixtures',
);
const depcruiseBin = path.join(repoRoot, 'node_modules', '.bin', 'depcruise');
const configPath = path.join(repoRoot, '.dependency-cruiser.cjs');

const workspaces = [];
const results = [];

function write(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    typeof content === 'string'
      ? content
      : `${JSON.stringify(content, null, 2)}\n`,
  );
}

/**
 * files: { 'relative/path': string | object }; package.json manifests are objects.
 * Returns { root, run(), cleanup() }.
 */
export function createWorkspace(
  files,
  {
    globs = ['packages/*/*/{src,test}'],
    rootDeps = null,
    afterInstall = null,
  } = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), 'dep-rules-'));
  workspaces.push(root);
  write(path.join(root, 'package.json'), {
    name: 'fixture-root',
    private: true,
    ...(rootDeps ? { dependencies: rootDeps } : {}),
  });
  write(
    path.join(root, 'pnpm-workspace.yaml'),
    "packages:\n  - 'apps/*'\n  - 'tools/*'\n  - 'packages/*/*'\n",
  );
  cpSync(configPath, path.join(root, '.dependency-cruiser.cjs'));
  cpSync(fixturesDir, path.join(root, 'fixtures'), { recursive: true });
  for (const [rel, content] of Object.entries(files))
    write(path.join(root, rel), content);
  const install = spawnSync(
    'pnpm',
    [
      'install',
      '--offline',
      '--no-frozen-lockfile',
      '--ignore-scripts',
      '--config.confirmModulesPurge=false',
    ],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(
    install.status,
    0,
    `offline install failed:\n${install.stdout}\n${install.stderr}`,
  );
  if (afterInstall) afterInstall(root);
  return {
    root,
    // `drop`: rule names removed from a config copy (discriminating control). `transform`: JS
    // statements applied to the loaded config `c` (test-local variant such as scope: 'folder').
    // `args`: replaces the default globs.
    run({ drop = [], transform = '', args = globs } = {}) {
      let config = '.dependency-cruiser.cjs';
      if (drop.length > 0 || transform) {
        config = '.dependency-cruiser.variant.cjs';
        writeFileSync(
          path.join(root, config),
          `const c = require('./.dependency-cruiser.cjs');\n` +
            `c.forbidden = c.forbidden.filter((r) => !${JSON.stringify(drop)}.includes(r.name));\n` +
            `${transform}\nmodule.exports = c;\n`,
        );
      }
      const r = spawnSync(
        depcruiseBin,
        [...args, '--config', config, '--output-type', 'json'],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      let report = null;
      try {
        report = JSON.parse(r.stdout);
      } catch {
        // non-JSON output: a failed run
      }
      return {
        status: r.status,
        stdout: r.stdout,
        stderr: r.stderr,
        modules: report ? report.modules.map((m) => m.source) : [],
        violations: report
          ? report.summary.violations.map((v) => ({
              rule: v.rule.name,
              from: v.from,
              to: v.to,
            }))
          : [],
      };
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

after(() => {
  for (const w of workspaces) rmSync(w, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------
// G-ISO: undeclared-import isolation through pnpm's real node_modules layout.
// ---------------------------------------------------------------------------------------------

const X_FILES = {
  'packages/domain/x/package.json': {
    name: '@offscreen/x',
    version: '0.0.0',
    type: 'module',
    exports: { '.': './dist/src/index.js' },
  },
  'packages/domain/x/dist/src/index.js': 'export const x = 1;\n',
};
const X_RESOLVED = 'packages/domain/x/dist/src/index.js';

function consumer(depField, importFile) {
  const manifest = {
    name: '@offscreen/consumer',
    version: '0.0.0',
    type: 'module',
  };
  if (depField) manifest[depField] = { '@offscreen/x': 'workspace:*' };
  return {
    ...X_FILES,
    'packages/domain/consumer/package.json': manifest,
    [`packages/domain/consumer/${importFile}`]:
      "import { x } from '@offscreen/x';\nexport const y = x;\n",
  };
}

const PROD = 'src/index.ts';
const TEST = 'test/index.test.ts';

// expectRefused: the G-ISO requirement. `observed` is what depcruise actually does today.
const gIso = [
  {
    id: 'P',
    label: 'dependencies',
    files: consumer('dependencies', PROD),
    expectRefused: false,
  },
  {
    id: 'N1',
    label: 'undeclared, production',
    files: consumer(null, PROD),
    expectRefused: true,
  },
  {
    id: 'N2',
    label: 'undeclared, test file',
    files: consumer(null, TEST),
    expectRefused: true,
  },
  {
    id: 'N3a',
    label: 'devDependencies only',
    files: consumer('devDependencies', PROD),
    expectRefused: true,
  },
  {
    id: 'N3b',
    label: 'optionalDependencies only',
    files: consumer('optionalDependencies', PROD),
    expectRefused: true,
  },
  {
    id: 'N4',
    label: 'peerDependencies',
    files: consumer('peerDependencies', PROD),
    expectRefused: false,
  },
];

// Observed behavior is pinned per case. Where it differs from the G-ISO requirement it is a
// named expected gap: a native fix flips that assertion (and Branch A of D01-07 applies).
const observedGaps = new Map(); // id -> { refused:boolean } filled after run

for (const c of gIso) {
  test(`G-ISO ${c.id}: ${c.label}`, () => {
    const ws = createWorkspace(c.files);
    try {
      const { violations } = ws.run();
      const hits = violations.filter(
        (v) => v.to === X_RESOLVED || v.to.includes('@offscreen/x'),
      );
      const refused = violations.length > 0;
      results.push({
        case: c.id,
        label: c.label,
        observed: refused ? 'refused' : 'resolved',
        rule: refused
          ? [...new Set(violations.map((v) => v.rule))].join(',')
          : '-',
        to: refused
          ? [...new Set(violations.map((v) => v.to))].join(',')
          : X_RESOLVED,
        required: c.expectRefused ? 'refused' : 'resolved',
      });
      observedGaps.set(c.id, { refused, violations, hits });
      if (c.id === 'P' || c.id === 'N4') {
        assert.deepEqual(
          violations,
          [],
          `${c.id} must resolve with no violation`,
        );
      }
    } finally {
      ws.cleanup();
    }
  });
}

// Pin today's actual behavior. Undeclared imports (N1, N2) are refused by `no-unresolvable` with the
// unresolved specifier as `to`. NAMED EXPECTED GAP: a workspace listed only in devDependencies or
// optionalDependencies (N3a, N3b) still resolves, because pnpm links those fields; G-ISO is FAIL and
// D01-07 takes Branch B. When a native fix lands these two assertions flip.
test('G-ISO pinned observed behavior (N3 expected gap)', () => {
  for (const id of ['N1', 'N2']) {
    const o = observedGaps.get(id);
    assert.ok(o, `case ${id} did not run`);
    assert.deepEqual(
      o.violations.map((v) => [v.rule, v.to]),
      [['no-unresolvable', '@offscreen/x']],
      `${id} refusal changed`,
    );
  }
  for (const id of ['N3a', 'N3b']) {
    const o = observedGaps.get(id);
    assert.ok(o, `case ${id} did not run`);
    assert.deepEqual(
      o.violations,
      [],
      `${id}: expected gap closed natively; flip to a refusal assertion`,
    );
  }
});

after(() => {
  const rows = results.sort((a, b) => a.case.localeCompare(b.case));
  const refusalOk = ['N1', 'N2', 'N3a', 'N3b'].every(
    (id) => rows.find((r) => r.case === id)?.observed === 'refused',
  );
  const resolveOk = ['P', 'N4'].every(
    (id) => rows.find((r) => r.case === id)?.observed === 'resolved',
  );
  console.log('\nG-ISO result table');
  console.table(rows);
  console.log(`G-ISO ${refusalOk && resolveOk ? 'PASS' : 'FAIL'}`);
});

// ---------------------------------------------------------------------------------------------
// T06 rule fixtures. Each group is one temp workspace and one depcruise run; each case asserts
// the exact `to` paths of one rule for one source file. Every negative also has a discriminating
// control: the same workspace re-run with the rule removed from a config copy must no longer
// produce the asserted violation.
// ---------------------------------------------------------------------------------------------

const GLOB_BY_TREE = {
  apps: 'apps/*/{app,src,test}',
  packages: 'packages/*/*/{src,test}',
  tools: 'tools/*/{src,test,scripts}',
};
// A glob whose parent tree does not exist exits nonzero (see the fail-closed group), so each group
// names only the trees it creates.
const globsFor = (files) =>
  Object.entries(GLOB_BY_TREE)
    .filter(([t]) => Object.keys(files).some((f) => f.startsWith(`${t}/`)))
    .map(([, g]) => g);
const stub = (name, depth) =>
  `file:${'../'.repeat(depth)}fixtures/stubs/${name}`;
const pkgJson = (name, exportsMap, extra = {}) => ({
  name,
  version: '0.0.0',
  type: 'module',
  ...(exportsMap ? { exports: exportsMap } : {}),
  ...extra,
});
/** A built workspace: manifest plus emitted dist files. */
const built = (
  dir,
  name,
  exportsMap,
  distFiles = { 'dist/src/index.js': 'export const v = 1;\n' },
  extra = {},
) => ({
  [`${dir}/package.json`]: pkgJson(name, exportsMap, extra),
  ...Object.fromEntries(
    Object.entries(distFiles).map(([f, c]) => [`${dir}/${f}`, c]),
  ),
});
const IMPORT = (spec) => `import '${spec}';\n`;

function tosFor(result, rule, from) {
  return result.violations
    .filter((v) => v.rule === rule && v.from === from)
    .map((v) => v.to)
    .sort();
}

/**
 * group: { name, files, options, cases: [{ id, rule, from, to: [] (expected resolved paths),
 * drop?: rules removed for the control (defaults to [rule]) }] }. `to: []` is a positive case.
 */
function defineGroup(group) {
  test(`T06 ${group.name}`, () => {
    const ws = createWorkspace(group.files, {
      globs: globsFor(group.files),
      ...group.options,
    });
    try {
      const base = ws.run();
      if (process.env.DEP_RULES_DUMP)
        console.log(
          group.name,
          JSON.stringify(base.violations, null, 1),
          base.modules,
        );
      assert.equal(
        base.status,
        0,
        `warn-only config must exit 0:\n${base.stderr}`,
      );
      for (const c of group.cases) {
        const observed = tosFor(base, c.rule, c.from);
        if (process.env.DEP_RULES_DUMP)
          console.log(c.id, c.rule, c.from, observed);
        results2.push({
          case: c.id,
          rule: c.rule,
          kind: c.to.length ? 'negative' : 'positive',
          from: c.from,
          to: c.to.length ? c.to.join(',') : '-',
          exit: base.status,
        });
        assert.deepEqual(
          observed,
          [...c.to].sort(),
          `${c.id}: ${c.rule} from ${c.from}`,
        );
        if (c.to.length > 0) {
          const control = ws.run({ drop: c.drop ?? [c.rule] });
          assert.notDeepEqual(
            tosFor(control, c.rule, c.from),
            observed,
            `${c.id}: control run with ${c.rule} removed must lose the violation`,
          );
        }
      }
    } finally {
      ws.cleanup();
    }
  });
}
const results2 = [];
after(() => {
  console.log('\nT06 case table');
  console.table(results2);
});

const X = built(
  'packages/domain/x',
  '@offscreen/x',
  { '.': './dist/src/index.js' },
  {
    'dist/src/index.js': 'export const x = 1;\n',
    'dist/src/y.js': 'export const y = 1;\n',
  },
);
const NODIST = {
  'packages/domain/nodist/package.json': pkgJson('@offscreen/nodist', {
    '.': './dist/src/index.js',
  }),
};

const EXT = (n) =>
  `node_modules/.pnpm/${n}@file+fixtures+stubs+${n}/node_modules/${n}/index.js`;

// --- no-unresolvable / no-undeclared / no-dev-dep-in-production --------------------------------
defineGroup({
  name: 'resolution and declaration rules',
  options: {
    rootDeps: { yaml: stub('yaml', 0), typescript: stub('typescript', 0) },
  },
  files: {
    ...X,
    ...NODIST,
    'packages/domain/c2/package.json': pkgJson('@offscreen/c2', null, {
      dependencies: { 'ext-other': stub('ext-other', 3) },
    }),
    'packages/domain/c2/src/index.ts': IMPORT('ext-other'),
    'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null, {
      dependencies: {
        '@offscreen/x': 'workspace:*',
        '@offscreen/nodist': 'workspace:*',
        'ext-prod': stub('ext-prod', 3),
      },
      devDependencies: { 'ext-dev': stub('ext-dev', 3) },
    }),
    'packages/domain/c1/src/ok.ts':
      "import '@offscreen/x';\nimport 'ext-prod';\n",
    'packages/domain/c1/src/subpath.ts': IMPORT('@offscreen/x/src/y'),
    'packages/domain/c1/src/nodist.ts': IMPORT('@offscreen/nodist'),
    'packages/domain/c1/src/hoisted-yaml.ts': IMPORT('yaml'),
    'packages/domain/c1/src/hoisted-ts.ts': IMPORT('typescript'),
    'packages/domain/c1/src/sibling-dep.ts': IMPORT('ext-other'),
    'packages/domain/c1/src/dev.ts': IMPORT('ext-dev'),
    'packages/domain/c1/test/dev.test.ts': IMPORT('ext-dev'),
    'apps/web/package.json': pkgJson('@offscreen/web', null),
    'apps/web/app/page.tsx': "import '@/lib/thing';\nimport './local';\n",
    'apps/web/app/local.ts': 'export const l = 1;\n',
  },
  cases: [
    {
      id: 'UR-P resolves',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/ok.ts',
      to: [],
    },
    {
      id: 'UR-N1 non-exported subpath',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/subpath.ts',
      to: ['@offscreen/x/src/y'],
    },
    {
      id: 'UR-N2 workspace not built',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/nodist.ts',
      to: ['@offscreen/nodist'],
    },
    {
      id: 'UR-N3 @/ alias in apps/web',
      rule: 'no-unresolvable',
      from: 'apps/web/app/page.tsx',
      to: ['@/lib/thing'],
    },
    {
      id: 'UR-P2 relative in apps/web',
      rule: 'no-unresolvable',
      from: 'apps/web/app/local.ts',
      to: [],
    },
    {
      id: 'UD-P declared',
      rule: 'no-undeclared',
      from: 'packages/domain/c1/src/ok.ts',
      to: [],
    },
    {
      id: 'UD-N1 root-hoisted yaml',
      rule: 'no-undeclared',
      from: 'packages/domain/c1/src/hoisted-yaml.ts',
      to: [EXT('yaml')],
    },
    {
      id: 'UD-N2 root-hoisted typescript',
      rule: 'no-undeclared',
      from: 'packages/domain/c1/src/hoisted-ts.ts',
      to: [EXT('typescript')],
    },
    // Declared only in a sibling manifest: pnpm does not link it, so it is unresolvable, not undeclared.
    {
      id: 'UD-N3 sibling-only dep',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/sibling-dep.ts',
      to: ['ext-other'],
    },
    {
      id: 'UD-N3b sibling-only dep (no-undeclared silent)',
      rule: 'no-undeclared',
      from: 'packages/domain/c1/src/sibling-dep.ts',
      to: [],
    },
    {
      id: 'DD-P dependency',
      rule: 'no-dev-dep-in-production',
      from: 'packages/domain/c1/src/ok.ts',
      to: [],
    },
    {
      id: 'DD-P2 devDep in test file',
      rule: 'no-dev-dep-in-production',
      from: 'packages/domain/c1/test/dev.test.ts',
      to: [],
    },
    {
      id: 'DD-N1 devDep in production',
      rule: 'no-dev-dep-in-production',
      from: 'packages/domain/c1/src/dev.ts',
      to: [EXT('ext-dev')],
    },
  ],
});

// --- ownership rules ---------------------------------------------------------------------------
const API_EXPORTS = {
  './app': './dist/src/app.js',
  './config': './dist/src/config/env.schema.js',
  './other': './dist/src/other.js',
};
const API_DIST = {
  'dist/src/app.js': 'export const app = 1;\n',
  'dist/src/config/env.schema.js': 'export const env = 1;\n',
  'dist/src/other.js': 'export const other = 1;\n',
};
const OWN_DEPS = {
  '@offscreen/x': 'workspace:*',
  '@offscreen/api': 'workspace:*',
  '@offscreen/tool': 'workspace:*',
  '@offscreen/db': 'workspace:*',
};
defineGroup({
  name: 'ownership rules',
  files: {
    ...X,
    ...built('apps/api', '@offscreen/api', API_EXPORTS, API_DIST),
    ...built('tools/tool', '@offscreen/tool', { '.': './dist/src/index.js' }),
    ...built(
      'packages/foundation/db',
      '@offscreen/db',
      { '.': './dist/src/index.js' },
      {
        'dist/src/index.js': 'export const db = 1;\n',
        'dist/src/schema.js': 'export const s = 1;\n',
      },
    ),
    'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null, {
      dependencies: { ...OWN_DEPS, '@offscreen/game': 'workspace:*' },
    }),
    'packages/domain/c1/src/own.ts':
      "import './own2';\nimport '@offscreen/x';\nimport '@offscreen/db';\n",
    'packages/domain/c1/src/own2.ts': 'export const o = 1;\n',
    'packages/domain/c1/src/cross-rel.ts': IMPORT('../../x/dist/src/y.js'),
    'packages/domain/c1/src/app.ts': IMPORT('@offscreen/api/app'),
    'packages/domain/c1/src/tool.ts': IMPORT('@offscreen/tool'),
    'packages/domain/c1/src/retired-pkg.ts': IMPORT('@offscreen/application'),
    'packages/domain/c1/src/retired-db.ts': IMPORT('@offscreen/db/schema'),
    'packages/domain/c1/src/retired-alias.ts': IMPORT('@offscreen/game'),
    ...built('packages/domain/game', '@offscreen/game', {
      '.': './dist/src/index.js',
    }),
    'tools/api-integration/package.json': pkgJson(
      '@offscreen/api-integration',
      null,
      { dependencies: OWN_DEPS },
    ),
    'tools/api-integration/src/allowed.ts':
      "import '@offscreen/api/app';\nimport '@offscreen/api/config';\nimport '@offscreen/tool';\n",
    'tools/api-integration/src/bad.ts': IMPORT('@offscreen/api/other'),
    'apps/web/package.json': pkgJson('@offscreen/web', null, {
      dependencies: OWN_DEPS,
    }),
    'apps/web/src/to-api.ts': IMPORT('@offscreen/api/other'),
  },
  cases: [
    {
      id: 'XR-P same package',
      rule: 'no-cross-package-relative',
      from: 'packages/domain/c1/src/own.ts',
      to: [],
    },
    {
      id: 'XR-N file in another workspace',
      rule: 'no-cross-package-relative',
      from: 'packages/domain/c1/src/cross-rel.ts',
      to: ['packages/domain/x/dist/src/y.js'],
    },
    {
      id: 'IA-P tools/api-integration exception',
      rule: 'no-import-app',
      from: 'tools/api-integration/src/allowed.ts',
      to: [],
    },
    {
      id: 'IA-P2 exception, allowed targets',
      rule: 'no-import-app-api-integration',
      from: 'tools/api-integration/src/allowed.ts',
      to: [],
    },
    {
      id: 'IA-N1 package imports app',
      rule: 'no-import-app',
      from: 'packages/domain/c1/src/app.ts',
      to: ['apps/api/dist/src/app.js'],
    },
    {
      id: 'IA-N2 app imports other app',
      rule: 'no-import-app',
      from: 'apps/web/src/to-api.ts',
      to: ['apps/api/dist/src/other.js'],
    },
    {
      id: 'IA-N3 api-integration, non-exception target',
      rule: 'no-import-app-api-integration',
      from: 'tools/api-integration/src/bad.ts',
      to: ['apps/api/dist/src/other.js'],
    },
    {
      id: 'IA-N3b api-integration is not caught by no-import-app',
      rule: 'no-import-app',
      from: 'tools/api-integration/src/bad.ts',
      to: [],
    },
    {
      id: 'IT-P tool imports tool',
      rule: 'no-import-tool',
      from: 'tools/api-integration/src/allowed.ts',
      to: [],
    },
    {
      id: 'IT-N package imports tool',
      rule: 'no-import-tool',
      from: 'packages/domain/c1/src/tool.ts',
      to: ['tools/tool/dist/src/index.js'],
    },
    {
      id: 'RI-P live package and db root',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/own.ts',
      to: [],
    },
    {
      id: 'RI-N1 retired workspace name',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/retired-pkg.ts',
      to: ['@offscreen/application'],
    },
    // NAMED EXPECTED GAP: the name patterns match the specifier or a node_modules path only. A retired
    // workspace that resolves to a real workspace directory (the "alias returns" case) is not caught.
    {
      id: 'RI-G EXPECTED GAP alias returns (resolved retired workspace)',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/retired-alias.ts',
      to: [],
    },
    {
      id: 'RI-N2 retired db subpath',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/retired-db.ts',
      to: ['@offscreen/db/schema'],
    },
  ],
});

// --- no-cycle, dist semantics, parse failure, fail-closed -------------------------------------
const CYCLE_FILES = {
  'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null),
  'packages/domain/c1/src/a.ts': "import './b';\nexport const a = 1;\n",
  'packages/domain/c1/src/b.ts': "import './a';\nexport const b = 1;\n",
  'packages/domain/c1/src/solo.ts': 'export const s = 1;\n',
  // Folder-only cycle (f1 -> f2 -> f1 through distinct files): proves the folder-scope copy works.
  'packages/domain/c1/src/f1/x.ts': "import '../f2/y';\n",
  'packages/domain/c1/src/f1/z.ts': 'export const z = 1;\n',
  'packages/domain/c1/src/f2/y.ts': "import '../f1/z';\n",
  // Cross-package cycle through distinct files: pa's source imports pb's root; pb's source imports
  // pa's `./side` export. The emitted dist mirrors the source imports of a real build.
  ...built(
    'packages/domain/pa',
    '@offscreen/pa',
    { '.': './dist/src/index.js', './side': './dist/src/side.js' },
    {
      'dist/src/index.js': "import '@offscreen/pb';\n",
      'dist/src/side.js': 'export const side = 1;\n',
    },
    { dependencies: { '@offscreen/pb': 'workspace:*' } },
  ),
  'packages/domain/pa/src/index.ts': IMPORT('@offscreen/pb'),
  'packages/domain/pa/src/side.ts': 'export const side = 1;\n',
  ...built(
    'packages/domain/pb',
    '@offscreen/pb',
    { '.': './dist/src/index.js' },
    {
      'dist/src/index.js': "import '@offscreen/pa/side';\n",
    },
    { dependencies: { '@offscreen/pa': 'workspace:*' } },
  ),
  'packages/domain/pb/src/index.ts': IMPORT('@offscreen/pa/side'),
};

test('T06 no-cycle: file cycle detected; cross-package cycle through distinct files', () => {
  const ws = createWorkspace(CYCLE_FILES, {
    globs: ['packages/*/*/{src,test}'],
  });
  try {
    const base = ws.run();
    if (process.env.DEP_RULES_DUMP)
      console.log(
        'cycle',
        JSON.stringify(base.violations, null, 1),
        base.modules,
      );
    const cyc = (r) => r.violations.filter((v) => v.rule === 'no-cycle');
    assert.deepEqual(
      cyc(base)
        .map((v) => [v.from, v.to])
        .sort(),
      [['packages/domain/c1/src/a.ts', 'packages/domain/c1/src/b.ts']],
      'file cycle: reported once, on the member depcruise visits first',
    );
    assert.deepEqual(
      tosFor(base, 'no-cycle', 'packages/domain/c1/src/solo.ts'),
      [],
      'acyclic file is clean',
    );
    const dropped = ws.run({ drop: ['no-cycle'] });
    assert.deepEqual(
      cyc(dropped),
      [],
      'control: removing no-cycle loses the file-cycle violation',
    );
    results2.push({
      case: 'CY-N1 file cycle',
      rule: 'no-cycle',
      kind: 'negative',
      from: 'packages/domain/c1/src/a.ts',
      to: 'packages/domain/c1/src/b.ts',
      exit: base.status,
    });
    results2.push({
      case: 'CY-P acyclic',
      rule: 'no-cycle',
      kind: 'positive',
      from: 'packages/domain/c1/src/solo.ts',
      to: '-',
      exit: base.status,
    });

    // Cross-package cycle (pa <-> pb through different files and different dist files).
    const crossFile = cyc(base).filter((v) =>
      v.from.startsWith('packages/domain/p'),
    );
    const folder = ws.run({
      transform:
        "c.forbidden.find((r) => r.name === 'no-cycle').scope = 'folder';",
    });
    const crossFolder = folder.violations.filter(
      (v) => v.rule === 'no-cycle' && v.from.startsWith('packages/domain/p'),
    );
    const folderOnly = folder.violations.filter(
      (v) => v.rule === 'no-cycle' && v.from.includes('/src/f'),
    );
    assert.ok(
      folderOnly.length > 0,
      'folder-scope copy is live: it detects the folder-only cycle',
    );
    assert.deepEqual(
      cyc(base).filter((v) => v.from.includes('/src/f')),
      [],
      'file scope does not see the folder-only cycle',
    );
    results2.push({
      case: 'CY-P2 folder-scope copy detects folder-only cycle',
      rule: 'no-cycle (scope folder, test-local copy)',
      kind: 'control',
      from: folderOnly[0].from,
      to: folderOnly[0].to,
      exit: folder.status,
    });
    if (process.env.DEP_RULES_DUMP)
      console.log(
        'cross',
        crossFile,
        'folder',
        JSON.stringify(folder.violations),
        folder.status,
      );
    // NAMED EXPECTED GAP (package-source-cycle carry row): neither the file nor the folder scope
    // sees this cycle. Workspace edges resolve into each dependency's dist, and dist files never
    // import back into `src`, so the reachable graph from the source roots is acyclic at both scopes.
    assert.deepEqual(
      crossFile,
      [],
      'EXPECTED GAP: file scope misses the cross-package cycle',
    );
    assert.deepEqual(
      crossFolder,
      [],
      'EXPECTED GAP: folder scope misses the cross-package cycle',
    );
    results2.push({
      case: 'CY-N2 cross-package (file scope)',
      rule: 'no-cycle',
      kind: 'EXPECTED GAP',
      from: 'packages/domain/pa/src/index.ts',
      to: '(not detected)',
      exit: base.status,
    });
    results2.push({
      case: 'CY-N2b cross-package (folder scope copy)',
      rule: 'no-cycle',
      kind: 'EXPECTED GAP',
      from: 'packages/domain/pa/src/index.ts',
      to: '(not detected)',
      exit: folder.status,
    });
  } finally {
    ws.cleanup();
  }
});

test('T06 dist semantics: stale dist-only file never enters the graph; source edge into exported dist is resolved and checked', () => {
  const ws = createWorkspace(
    {
      ...built(
        'packages/domain/dx',
        '@offscreen/dx',
        { '.': './dist/src/index.js' },
        {
          'dist/src/index.js': "import './missing.js';\n",
          'dist/src/stale.js': "import 'nope-stale';\n",
        },
      ),
      'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null, {
        dependencies: { '@offscreen/dx': 'workspace:*' },
      }),
      'packages/domain/c1/src/uses.ts': IMPORT('@offscreen/dx'),
    },
    { globs: ['packages/*/*/{src,test}'] },
  );
  try {
    const r = ws.run();
    if (process.env.DEP_RULES_DUMP)
      console.log('dist', JSON.stringify(r.violations), r.modules);
    assert.equal(r.status, 0);
    assert.ok(
      !r.modules.includes('packages/domain/dx/dist/src/stale.js'),
      'stale dist-only file is not in the graph',
    );
    assert.ok(
      !r.violations.some((v) => v.from.endsWith('stale.js')),
      'stale dist-only file raises nothing',
    );
    assert.ok(
      r.modules.includes('packages/domain/dx/dist/src/index.js'),
      'exported dist file is resolved into the graph',
    );
    assert.deepEqual(
      tosFor(r, 'no-unresolvable', 'packages/domain/c1/src/uses.ts'),
      [],
      'the source edge into dist resolves',
    );
    assert.deepEqual(
      tosFor(r, 'no-unresolvable', 'packages/domain/dx/dist/src/index.js'),
      ['./missing.js'],
      'the reached dist file is itself checked',
    );
    const control = ws.run({ drop: ['no-unresolvable'] });
    assert.deepEqual(
      tosFor(
        control,
        'no-unresolvable',
        'packages/domain/dx/dist/src/index.js',
      ),
      [],
      'control: rule removed, dist violation lost',
    );
    results2.push({
      case: 'DS-P stale dist-only file absent from graph',
      rule: '(graph)',
      kind: 'positive',
      from: '-',
      to: 'packages/domain/dx/dist/src/stale.js not in modules',
      exit: r.status,
    });
    results2.push({
      case: 'DS-N source edge into dist checked',
      rule: 'no-unresolvable',
      kind: 'negative',
      from: 'packages/domain/dx/dist/src/index.js',
      to: './missing.js',
      exit: r.status,
    });
  } finally {
    ws.cleanup();
  }
});

test('T06 parse failure and fail-closed operational cases', () => {
  const files = {
    'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null),
    'packages/domain/c1/src/ok.ts': 'export const ok = 1;\n',
    'packages/domain/badjs/package.json': pkgJson('@offscreen/badjs', null),
    'packages/domain/badjs/src/broken.js': 'export const = ;\n',
    'packages/domain/badts/package.json': pkgJson('@offscreen/badts', null),
    'packages/domain/badts/src/broken.ts': 'export const = ;\n',
    'packages/domain/malformed/package.json': pkgJson(
      '@offscreen/malformed',
      null,
      {
        dependencies: { 'ext-prod': stub('ext-prod', 3) },
      },
    ),
    'packages/domain/malformed/src/ok.ts': IMPORT('ext-prod'),
    'packages/domain/malformed2/package.json': pkgJson(
      '@offscreen/malformed2',
      null,
    ),
    'packages/domain/malformed2/src/ok.ts': 'export const m = 1;\n',
  };
  const ws = createWorkspace(files, {
    globs: ['packages/domain/c1/src'],
  });
  try {
    const record = (id, rule, from, r, note) => {
      if (process.env.DEP_RULES_DUMP)
        console.log(
          id,
          r.status,
          JSON.stringify(r.violations),
          r.stderr.slice(0, 300),
          r.stdout.slice(0, 200),
        );
      results2.push({
        case: id,
        rule,
        kind: 'negative',
        from,
        to: note,
        exit: r.status,
      });
    };
    const clean = ws.run();
    assert.equal(clean.status, 0, 'control: clean tree exits 0');

    const badJs = ws.run({ args: ['packages/domain/badjs/src'] });
    record(
      'PF-N1 unparsable .js',
      '(parse)',
      'packages/domain/badjs/src/broken.js',
      badJs,
      'exit 0, no violation (EXPECTED GAP)',
    );
    const badTs = ws.run({ args: ['packages/domain/badts/src'] });
    record(
      'PF-N2 unparsable .ts',
      '(parse)',
      'packages/domain/badts/src/broken.ts',
      badTs,
      'exit 0, no violation (EXPECTED GAP)',
    );
    // NAMED EXPECTED GAP (parse-failed carry row): depcruise recovers from syntax errors in both
    // .js and .ts, reports the file as a module and exits 0 with no violation, so an unparsable
    // source is NOT a failed run. When a native option or fix makes this nonzero, flip these two.
    for (const [id, r] of [
      ['PF-N1', badJs],
      ['PF-N2', badTs],
    ]) {
      assert.equal(
        r.status,
        0,
        `${id} EXPECTED GAP: unparsable source exits 0`,
      );
      assert.deepEqual(
        r.violations,
        [],
        `${id} EXPECTED GAP: no violation raised`,
      );
    }

    const missingTree = ws.run({
      args: ['packages/domain/c1/src', 'tools/*/{src,test,scripts}'],
    });
    record(
      'FC-N1 glob under a missing parent tree',
      '(operational)',
      'tools/*/{src,test,scripts}',
      missingTree,
      'ENOENT scandir tools',
    );
    assert.notEqual(
      missingTree.status,
      0,
      'glob under a missing tree fails the run',
    );
    const missingDir = ws.run({ args: ['packages/domain/nosuch/src'] });
    record(
      'FC-N2 literal missing directory',
      '(operational)',
      'packages/domain/nosuch/src',
      missingDir,
      'Cannot open ... Does it exist?',
    );
    assert.notEqual(
      missingDir.status,
      0,
      'a literal missing directory fails the run',
    );
    const emptyGlob = ws.run({
      args: ['packages/domain/c1/src', 'packages/domain/*/scripts'],
    });
    record(
      'FC-N3 glob matching nothing under an existing tree',
      '(operational)',
      'packages/domain/*/scripts',
      emptyGlob,
      'exit 0, silent (EXPECTED GAP)',
    );
    // NAMED EXPECTED GAP: only a missing parent directory or a literal missing path fails; a glob that
    // matches nothing under an existing tree is silently accepted.
    assert.equal(emptyGlob.status, 0);

    const wellFormed = ws.run({ args: ['packages/domain/malformed/src'] });
    assert.equal(wellFormed.status, 0);
    assert.deepEqual(
      wellFormed.violations,
      [],
      'control: the same source is clean with a valid manifest',
    );
    writeFileSync(
      path.join(ws.root, 'packages/domain/malformed/package.json'),
      '{ "name": "@offscreen/malformed", ',
    );
    writeFileSync(
      path.join(ws.root, 'packages/domain/malformed2/package.json'),
      '{ "name": ',
    );
    const malformed = ws.run({ args: ['packages/domain/malformed/src'] });
    record(
      'FC-N4 malformed package.json',
      '(operational)',
      'packages/domain/malformed/package.json',
      malformed,
      JSON.stringify(malformed.violations.map((v) => v.rule)),
    );
    // NAMED EXPECTED GAP (manifest-unreadable carry row, as G-ISO N3): see assertions below.
    // depcruise does not fail on an unreadable manifest: exit 0, no message. The only effect is
    // that the importing package's imports stop resolving (no-unresolvable, a `warn` today).
    assert.equal(
      malformed.status,
      0,
      'FC-N4 EXPECTED GAP: malformed manifest exits 0',
    );
    assert.deepEqual(malformed.violations, [
      {
        rule: 'no-unresolvable',
        from: 'packages/domain/malformed/src/ok.ts',
        to: 'ext-prod',
      },
    ]);
    assert.equal(
      malformed.stderr,
      '',
      'FC-N4 EXPECTED GAP: no diagnostic is printed',
    );
    const silent = ws.run({ args: ['packages/domain/malformed2/src'] });
    assert.equal(silent.status, 0);
    assert.deepEqual(
      silent.violations,
      [],
      'FC-N4b EXPECTED GAP: a malformed manifest with an import-free source is wholly silent',
    );
    record(
      'FC-N4b malformed package.json, import-free source',
      '(operational)',
      'packages/domain/malformed2/package.json',
      silent,
      'silent',
    );
  } finally {
    ws.cleanup();
  }
});
