// Dependency-rule fixtures (MONO-D01-05). Each test builds a temp pnpm workspace that mirrors the
// repository layout, installs it offline, runs the repository's depcruise with the unchanged
// production config and asserts the rule name and resolved `to` path.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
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
        // source -> resolved targets, for assertions about edges depcruise did or did not record
        deps: report
          ? Object.fromEntries(
              report.modules.map((m) => [
                m.source,
                m.dependencies.map((d) => d.resolved),
              ]),
            )
          : {},
        violations: report
          ? report.summary.violations.map((v) => ({
              rule: v.rule.name,
              severity: v.rule.severity,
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
function defineGroup(group, label = 'T06') {
  test(`${label} ${group.name}`, () => {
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
      group.check?.(base, ws);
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
        if (c.severity) {
          for (const to of c.to) {
            assert.equal(
              base.violations.find(
                (v) => v.rule === c.rule && v.from === c.from && v.to === to,
              )?.severity,
              c.severity,
              `${c.id}: ${c.rule} severity`,
            );
          }
        }
        if (c.to.length > 0) {
          const control = ws.run({ drop: c.drop ?? [c.rule] });
          assert.deepEqual(
            tosFor(control, c.rule, c.from),
            [],
            `${c.id}: control run with ${c.rule} removed must lose the violation`,
          );
          // The violation must disappear because the rule is gone, not because the edge vanished.
          for (const to of c.to) {
            if (base.deps[c.from]?.includes(to)) {
              assert.ok(
                control.deps[c.from]?.includes(to),
                `${c.id}: edge ${c.from} -> ${to} must still be in the graph when ${c.rule} is removed`,
              );
            }
          }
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
      // A peer that is also a devDependency (for the package's own tests) is a legitimate production
      // import: dependency-cruiser types the edge ['npm-peer', 'npm-dev'].
      peerDependencies: { 'ext-peer': '*' },
      devDependencies: {
        'ext-dev': stub('ext-dev', 3),
        'ext-peer': stub('ext-peer', 3),
      },
    }),
    'packages/domain/c1/src/peer.ts': IMPORT('ext-peer'),
    'packages/domain/c1/src/ok.ts':
      "import '@offscreen/x';\nimport 'ext-prod';\n",
    'packages/domain/c1/src/subpath.ts': IMPORT('@offscreen/x/src/y'),
    'packages/domain/c1/src/nodist.ts': IMPORT('@offscreen/nodist'),
    'packages/domain/c1/src/hoisted-yaml.ts': IMPORT('yaml'),
    'packages/domain/c1/src/hoisted-ts.ts': IMPORT('typescript'),
    'packages/domain/c1/src/sibling-dep.ts': IMPORT('ext-other'),
    'packages/domain/c1/src/dev.ts': IMPORT('ext-dev'),
    'packages/domain/c1/src/unknown-ws.ts': IMPORT('@offscreen/missing'),
    'packages/domain/c1/src/unknown-ext.ts': IMPORT('not-installed-pkg'),
    'packages/domain/c1/src/unknown-rel.ts': IMPORT('./nope'),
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
      severity: 'error',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/subpath.ts',
      to: ['@offscreen/x/src/y'],
    },
    {
      id: 'UR-N2 workspace not built',
      severity: 'error',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/nodist.ts',
      to: ['@offscreen/nodist'],
    },
    {
      id: 'UR-N4 unknown workspace package',
      severity: 'error',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/unknown-ws.ts',
      to: ['@offscreen/missing'],
    },
    {
      id: 'UR-N5 external package that does not resolve stays warn',
      severity: 'warn',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/unknown-ext.ts',
      to: ['not-installed-pkg'],
    },
    {
      id: 'UR-N6 missing relative target (a warning)',
      severity: 'warn',
      rule: 'no-unresolvable',
      from: 'packages/domain/c1/src/unknown-rel.ts',
      to: ['./nope'],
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
      id: 'DD-P3 peer also listed in devDependencies',
      rule: 'no-dev-dep-in-production',
      from: 'packages/domain/c1/src/peer.ts',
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

// Every retired workspace name (except `game`, which RI-G covers through a resolved directory) and
// every retired @offscreen/db subpath; a coverage test ties both lists to the config.
const RETIRED_NAMES = [
  'application',
  'contracts',
  'identity-persistence',
  'story-persistence',
  'story-engine',
  'workflows',
  'lab-interface',
  'game-authority-protocol',
];
const RETIRED_DB = [
  'schema',
  'terminal-auth-schema',
  'draft-schema',
  'generation-schema',
  'story-schema',
  'launch-schema',
  'campaign-schema',
  'storyteller-schema',
  'admin-schema',
  'qa-schema',
  'outbox-schema',
  'outbox',
  'outbox-relay',
];
const RETIRED_SPECS = [
  ...RETIRED_NAMES.map((n) => ['name', `@offscreen/${n}`]),
  ...RETIRED_DB.map((n) => ['db', `@offscreen/db/${n}`]),
];
const retiredFile = (spec) =>
  `packages/domain/c1/src/ri-${spec.replace(/[^a-z-]/g, '_')}.ts`;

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
    ...Object.fromEntries(
      RETIRED_SPECS.map(([, spec]) => [retiredFile(spec), IMPORT(spec)]),
    ),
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
    {
      id: 'RI-G alias returns (resolved retired workspace directory)',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/retired-alias.ts',
      to: ['packages/domain/game/dist/src/index.js'],
    },
    {
      id: 'RI-N2 retired db subpath',
      rule: 'retired-identity',
      from: 'packages/domain/c1/src/retired-db.ts',
      to: ['@offscreen/db/schema'],
    },
    ...RETIRED_SPECS.map(([kind, spec]) => ({
      id: `RI-E ${kind === 'db' ? 'retired db subpath' : 'retired workspace'} ${spec}`,
      rule: 'retired-identity',
      from: retiredFile(spec),
      to: [spec],
    })),
  ],
});

// --- no-cycle, dist semantics, parse failure, fail-closed -------------------------------------
const CYCLE_FILES = {
  'packages/domain/c1/package.json': pkgJson('@offscreen/c1', null),
  'packages/domain/c1/src/a.ts': "import './b';\nexport const a = 1;\n",
  'packages/domain/c1/src/b.ts': "import './a';\nexport const b = 1;\n",
  'packages/domain/c1/src/solo.ts': 'export const s = 1;\n',
  // Type-only cycle: not reported, by design (tsPreCompilationDeps is false).
  'packages/domain/c1/src/ty-a.ts':
    "import type { B } from './ty-b';\nexport type A = { b?: B };\n",
  'packages/domain/c1/src/ty-b.ts':
    "import type { A } from './ty-a';\nexport type B = { a?: A };\n",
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
      [
        ...tosFor(base, 'no-cycle', 'packages/domain/c1/src/ty-a.ts'),
        ...tosFor(base, 'no-cycle', 'packages/domain/c1/src/ty-b.ts'),
      ],
      [],
      'type-only cycle is not reported (drop row: package-type-only-cycle, domain-type-only-cycle)',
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
    assert.ok(
      dropped.deps['packages/domain/c1/src/a.ts']?.includes(
        'packages/domain/c1/src/b.ts',
      ),
      'control: the a.ts -> b.ts edge is still in the graph without the rule',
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
    // that the importing package's imports stop resolving (no-unresolvable: an `error` for `@offscreen/*` specifiers, a `warn` for external ones such as this).
    assert.equal(
      malformed.status,
      0,
      'FC-N4 EXPECTED GAP: malformed manifest exits 0',
    );
    assert.deepEqual(malformed.violations, [
      {
        rule: 'no-unresolvable',
        severity: 'warn',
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

// ---------------------------------------------------------------------------------------------
// T07 rule fixtures: browser roots, schemas purity, peer isolation, workflow determinism,
// protected entrypoints, sql-free, db leaf and subpaths, computed specifiers, test exclusion.
// Same harness as T06: exact `to` paths per rule and source file, plus a drop-the-rule control for
// every negative. Server stand-ins resolve through real pnpm layouts so the node_modules path
// patterns of the production config are exercised, not bypassed.
// ---------------------------------------------------------------------------------------------

const T07 = (group) => defineGroup(group, 'T07');
const EXTP = (name, dir = name) =>
  `node_modules/.pnpm/${name.replace('/', '+')}@file+fixtures+stubs+${dir}/node_modules/${name}/index.js`;
const DRIZZLE = EXTP('drizzle-orm');
const SERVER_ONLY = EXTP('server-only');
const T_ACTIVITY = EXTP('@temporalio/activity', 'temporalio-activity');
// `better-auth` is generated into each temp workspace: its server root must resolve to
// `node_modules/better-auth/dist/index.js`, and `dist/` is gitignored so it cannot be a tracked stub.
const BETTER_AUTH_ROOT =
  'node_modules/.pnpm/better-auth@file+fixtures+stubs+better-auth/node_modules/better-auth/dist/index.js';
const BETTER_AUTH_REACT =
  'node_modules/.pnpm/better-auth@file+fixtures+stubs+better-auth/node_modules/better-auth/dist/client/react.js';
const BETTER_AUTH_STUB = {
  'fixtures/stubs/better-auth/package.json': {
    name: 'better-auth',
    version: '1.0.0',
    exports: { '.': './dist/index.js', './react': './dist/client/react.js' },
  },
  'fixtures/stubs/better-auth/dist/index.js': 'module.exports = {};\n',
  'fixtures/stubs/better-auth/dist/client/react.js': 'module.exports = {};\n',
};
const DEP3 = {
  'drizzle-orm': stub('drizzle-orm', 3),
  'server-only': stub('server-only', 3),
  'better-auth': stub('better-auth', 3),
  '@temporalio/activity': stub('temporalio-activity', 3),
  '@temporalio/workflow': stub('temporalio-workflow', 3),
};
const dep = (...names) =>
  Object.fromEntries(
    names.map((n) => [
      n,
      n.startsWith('@offscreen/') ? 'workspace:*' : DEP3[n],
    ]),
  );
const webPkg = (n, deps = {}) => ({
  ...{
    [`packages/web/${n}/package.json`]: pkgJson(
      `@offscreen/web-${n}`,
      { '.': './src/index.ts' },
      { dependencies: deps },
    ),
  },
  [`packages/web/${n}/src/index.ts`]: 'export const w = 1;\n',
});
const SRV = built(
  'packages/platform/srv',
  '@offscreen/srv',
  { '.': './dist/src/index.js', './schemas': './dist/src/schemas.js' },
  {
    'dist/src/index.js': 'export const srv = 1;\n',
    'dist/src/schemas.js': 'export const s = 1;\n',
  },
);
const DB_EXPORTS = {
  '.': './dist/src/index.js',
  './migrate': './dist/src/migrations/migrate.js',
  './extra': './dist/src/extra.js',
};
const DB_PKG = built('packages/foundation/db', '@offscreen/db', DB_EXPORTS, {
  'dist/src/index.js': 'export const db = 1;\n',
  'dist/src/migrations/migrate.js': 'export const migrate = 1;\n',
  'dist/src/extra.js': 'export const extra = 1;\n',
});
const CONFIG_PKG = built('packages/foundation/config', '@offscreen/config', {
  '.': './dist/src/index.js',
});
const DB_INDEX = 'packages/foundation/db/dist/src/index.js';
const SRV_INDEX = 'packages/platform/srv/dist/src/index.js';

// --- browser roots, web peer isolation, test/stories exclusion ---------------------------------
const W1 = 'packages/web/w1';
T07({
  name: 'browser roots: web package component and bridge',
  options: {},
  files: {
    ...SRV,
    ...BETTER_AUTH_STUB,
    ...webPkg('w2'),
    ...webPkg('design-system'),
    ...webPkg('library'),
    ...webPkg(
      'stories',
      dep('@offscreen/web-http', '@offscreen/web-library'),
    ),
    'packages/web/http/package.json': pkgJson(
      '@offscreen/web-http',
      { '.': './src/index.ts', './server': './src/server/index.ts' },
      {
        dependencies: dep(
          '@offscreen/web-stories',
          '@offscreen/web-design-system',
        ),
      },
    ),
    'packages/web/http/src/index.ts': 'export const http = 1;\n',
    'packages/web/http/src/server/index.ts': 'export const server = 1;\n',
    'packages/web/http/src/bad-feature.ts': IMPORT('@offscreen/web-stories'),
    'packages/web/http/src/bad-ui.ts': IMPORT('@offscreen/web-design-system'),
    'packages/web/stories/src/read.ts': IMPORT('@offscreen/web-http'),
    'packages/web/stories/src/server/load.ts': IMPORT(
      '@offscreen/web-http/server',
    ),
    'packages/web/stories/src/bad-server.ts': IMPORT(
      '@offscreen/web-http/server',
    ),
    'packages/web/stories/src/bad-peer.ts': IMPORT('@offscreen/web-library'),
    ...webPkg('w1', {
      ...dep(
        '@offscreen/srv',
        '@offscreen/web-w2',
        '@offscreen/web-design-system',
        'server-only',
        'better-auth',
      ),
    }),
    [`${W1}/src/components/ok.ts`]: IMPORT('@offscreen/srv/schemas'),
    [`${W1}/src/components/ok-auth-client.ts`]: IMPORT('better-auth/react'),
    [`${W1}/src/components/bad-root.ts`]: IMPORT('@offscreen/srv'),
    [`${W1}/src/components/bad-server-only.ts`]: IMPORT('server-only'),
    [`${W1}/src/components/bad-auth-server.ts`]: IMPORT('better-auth'),
    [`${W1}/src/components/bad-core.ts`]: IMPORT('node:fs'),
    [`${W1}/src/components/bad-server-path.ts`]: IMPORT('../server/reader'),
    // The bridge is itself a root: its helper file is under src/ and is checked on its own edge.
    [`${W1}/src/bridge.ts`]: "import './lib/mid';\nexport const bridge = 1;\n",
    [`${W1}/src/lib/mid.ts`]: IMPORT('@offscreen/srv'),
    // Server-only folder inside a web package is not a browser root.
    [`${W1}/src/server/reader.ts`]: IMPORT('@offscreen/srv'),
    // Peer isolation.
    [`${W1}/src/peer.ts`]: IMPORT('@offscreen/web-w2'),
    [`${W1}/src/ds.ts`]: IMPORT('@offscreen/web-design-system'),
    // Tests and stories are excluded from every production rule.
    [`${W1}/src/components/x.test.ts`]:
      "import '@offscreen/srv';\nimport '@offscreen/web-w2';\nimport 'server-only';\n",
    [`${W1}/src/components/x.stories.tsx`]:
      "import '@offscreen/srv';\nimport '@offscreen/web-w2';\nimport 'server-only';\n",
    [`${W1}/src/__tests__/tests/y.ts`]:
      "import '@offscreen/srv';\nimport '@offscreen/web-w2';\n",
    [`${W1}/test/z.ts`]:
      "import '@offscreen/srv';\nimport '@offscreen/web-w2';\n",
  },
  cases: [
    {
      id: 'BR-P1 ./schemas subpath allowed',
      rule: 'browser-no-server',
      from: `${W1}/src/components/ok.ts`,
      to: [],
    },
    {
      id: 'BR-P2 better-auth client subpath allowed',
      rule: 'browser-no-server',
      from: `${W1}/src/components/ok-auth-client.ts`,
      to: [],
    },
    {
      id: 'BR-N1 server package root',
      rule: 'browser-no-server',
      from: `${W1}/src/components/bad-root.ts`,
      to: [SRV_INDEX],
    },
    {
      id: 'BR-N2 server-only',
      rule: 'browser-no-server',
      from: `${W1}/src/components/bad-server-only.ts`,
      to: [SERVER_ONLY],
    },
    {
      id: 'BR-N3 better-auth server root (non-vacuous node_modules/better-auth/dist/index path)',
      rule: 'browser-no-server',
      from: `${W1}/src/components/bad-auth-server.ts`,
      to: [BETTER_AUTH_ROOT],
    },
    {
      id: 'BR-N4 node core module',
      rule: 'browser-no-server',
      from: `${W1}/src/components/bad-core.ts`,
      to: ['fs'],
    },
    {
      id: 'BR-N5 /server/ path in the same package',
      rule: 'browser-no-server',
      from: `${W1}/src/components/bad-server-path.ts`,
      to: [`${W1}/src/server/reader.ts`],
    },
    {
      id: 'BR-N6 bridge reaches server root through intermediate file',
      rule: 'browser-no-server',
      from: `${W1}/src/lib/mid.ts`,
      to: [SRV_INDEX],
    },
    {
      id: 'BR-P3 bridge file itself clean (its edge is local)',
      rule: 'browser-no-server',
      from: `${W1}/src/bridge.ts`,
      to: [],
    },
    {
      id: 'BR-P4 src/server folder is not a root',
      rule: 'browser-no-server',
      from: `${W1}/src/server/reader.ts`,
      to: [],
    },
    {
      id: 'WP-P1 shared leaf design-system allowed',
      rule: 'web-peer-isolation',
      from: `${W1}/src/ds.ts`,
      to: [],
    },
    {
      id: 'WP-N1 other web package refused',
      rule: 'web-peer-isolation',
      from: `${W1}/src/peer.ts`,
      to: ['packages/web/w2/src/index.ts'],
    },
    {
      id: 'WH-P1 feature imports the public HTTP entry',
      rule: 'web-peer-isolation',
      from: 'packages/web/stories/src/read.ts',
      to: [],
    },
    {
      id: 'WH-P2 feature server module imports the HTTP server entry',
      rule: 'web-peer-isolation',
      from: 'packages/web/stories/src/server/load.ts',
      to: [],
    },
    {
      id: 'WH-P3 feature server module is not a browser root',
      rule: 'browser-no-server',
      from: 'packages/web/stories/src/server/load.ts',
      to: [],
    },
    {
      id: 'WH-N1 browser source imports the HTTP server entry',
      rule: 'browser-no-server',
      from: 'packages/web/stories/src/bad-server.ts',
      to: ['packages/web/http/src/server/index.ts'],
    },
    {
      id: 'WH-N2 HTTP package imports a feature',
      rule: 'web-peer-isolation',
      from: 'packages/web/http/src/bad-feature.ts',
      to: ['packages/web/stories/src/index.ts'],
    },
    {
      id: 'WH-N3 HTTP package imports a web UI package',
      rule: 'web-http-leaf',
      from: 'packages/web/http/src/bad-ui.ts',
      to: ['packages/web/design-system/src/index.ts'],
    },
    {
      id: 'WH-N4 peer feature import stays refused',
      rule: 'web-peer-isolation',
      from: 'packages/web/stories/src/bad-peer.ts',
      to: ['packages/web/library/src/index.ts'],
    },
    {
      id: 'EX-P1 test file excluded (browser-no-server)',
      rule: 'browser-no-server',
      from: `${W1}/src/components/x.test.ts`,
      to: [],
    },
    {
      id: 'EX-P2 stories file excluded (browser-no-server)',
      rule: 'browser-no-server',
      from: `${W1}/src/components/x.stories.tsx`,
      to: [],
    },
    {
      id: 'EX-P3 tests/ directory excluded (browser-no-server)',
      rule: 'browser-no-server',
      from: `${W1}/src/__tests__/tests/y.ts`,
      to: [],
    },
    {
      id: 'EX-P4 test/ tree is not a root (browser-no-server)',
      rule: 'browser-no-server',
      from: `${W1}/test/z.ts`,
      to: [],
    },
    {
      id: 'EX-P5 test file excluded (web-peer-isolation)',
      rule: 'web-peer-isolation',
      from: `${W1}/src/components/x.test.ts`,
      to: [],
    },
    {
      id: 'EX-P6 stories file excluded (web-peer-isolation)',
      rule: 'web-peer-isolation',
      from: `${W1}/src/components/x.stories.tsx`,
      to: [],
    },
  ],
});

// --- schemas-pure and sql-free (schema closure), both emitted shapes ---------------------------
const AUTHN = built(
  'packages/platform/authn',
  '@offscreen/authn',
  {
    '.': './dist/src/index.js',
    './schemas': './dist/src/schemas.js',
    './db': './dist/src/db/tables.js',
  },
  {
    'dist/src/index.js': 'export const authn = 1;\n',
    'dist/src/schemas.js': 'export const s = 1;\n',
    'dist/src/db/tables.js': 'export const t = 1;\n',
  },
);
const schemaPkg = (name, exportsMap, dist, deps = {}, extra = {}) => ({
  ...built(
    `packages/platform/${name}`,
    `@offscreen/${name}`,
    exportsMap,
    dist,
    {
      dependencies: deps,
    },
  ),
  ...extra,
});
const SP = (n) => `packages/platform/${n}`;
T07({
  name: 'schemas-pure and sql-free: file and directory emitted shapes',
  options: {},
  files: {
    ...DB_PKG,
    ...BETTER_AUTH_STUB,
    ...AUTHN,
    ...webPkg(
      'w1',
      dep(
        '@offscreen/sp1',
        '@offscreen/sp2',
        '@offscreen/sp3',
        '@offscreen/sp4',
        '@offscreen/sp5',
        '@offscreen/db',
        'drizzle-orm',
        '@offscreen/authn',
      ),
    ),
    // sp1: file shape (`dist/src/schemas.js`), safe, with a pure sibling.
    ...schemaPkg(
      'sp1',
      { './schemas': './dist/src/schemas.js' },
      {
        'dist/src/schemas.js': "import './pure.js';\nexport const s = 1;\n",
        'dist/src/pure.js': 'export const p = 1;\n',
      },
    ),
    // sp2: directory shape (`dist/src/schemas/index.js`), safe.
    ...schemaPkg(
      'sp2',
      { './schemas': './dist/src/schemas/index.js' },
      {
        'dist/src/schemas/index.js':
          "import './part.js';\nexport const s = 1;\n",
        'dist/src/schemas/part.js': 'export const p = 1;\n',
      },
    ),
    // sp3: file shape, impure: db root, drizzle, node core, better-auth server root; client subpath allowed.
    ...schemaPkg(
      'sp3',
      { './schemas': './dist/src/schemas.js' },
      {
        'dist/src/schemas.js':
          "import '@offscreen/db';\nimport 'drizzle-orm';\nimport 'node:fs';\nimport 'better-auth';\nimport 'better-auth/react';\n",
      },
      dep('@offscreen/db', 'drizzle-orm', 'better-auth'),
      {
        // source shape of the same closure
        'packages/platform/sp3/src/schemas.ts':
          "import '@offscreen/db';\nimport 'drizzle-orm';\n",
      },
    ),
    // sp4: directory shape, impure.
    ...schemaPkg(
      'sp4',
      { './schemas': './dist/src/schemas/index.js' },
      {
        'dist/src/schemas/index.js':
          "import '@offscreen/db';\nimport 'drizzle-orm';\n",
      },
      dep('@offscreen/db', 'drizzle-orm'),
    ),
    // sp5: schemas closure leaves the schemas path through a helper that reaches db.
    ...schemaPkg(
      'sp5',
      { './schemas': './dist/src/schemas.js' },
      {
        'dist/src/schemas.js': "import './shared.js';\n",
        'dist/src/shared.js': "import '@offscreen/db';\n",
      },
      dep('@offscreen/db'),
    ),
    // Browser root reaching db access directly.
    'packages/web/w1/src/uses-schemas.ts':
      "import '@offscreen/sp1/schemas';\nimport '@offscreen/sp2/schemas';\nimport '@offscreen/sp3/schemas';\nimport '@offscreen/sp4/schemas';\nimport '@offscreen/sp5/schemas';\nimport '@offscreen/authn/schemas';\n",
    'packages/web/w1/src/bad-db.ts': IMPORT('@offscreen/db'),
    'packages/web/w1/src/bad-drizzle.ts': IMPORT('drizzle-orm'),
    'packages/web/w1/src/bad-authn-root.ts': IMPORT('@offscreen/authn'),
    'packages/web/w1/src/bad-authn-db.ts': IMPORT('@offscreen/authn/db'),
    'packages/web/w1/src/server/ok.ts': IMPORT('@offscreen/db'),
    'packages/web/w1/src/x.test.ts': IMPORT('@offscreen/db'),
    'packages/web/w1/src/x.stories.tsx': IMPORT('@offscreen/db'),
    // packages/commerce/entitlements/src is sql-free but not a browser root nor a schemas closure.
    ...built(
      'packages/commerce/entitlements',
      '@offscreen/entitlements',
      null,
      {},
      {
        dependencies: dep('@offscreen/db', 'drizzle-orm', '@offscreen/config'),
      },
    ),
    ...CONFIG_PKG,
    'packages/commerce/entitlements/src/ok.ts': IMPORT('@offscreen/config'),
    'packages/commerce/entitlements/src/bad-db.ts': IMPORT('@offscreen/db'),
    'packages/commerce/entitlements/src/bad-drizzle.ts': IMPORT('drizzle-orm'),
    'packages/commerce/entitlements/src/server/ok.ts': IMPORT('@offscreen/db'),
    'packages/commerce/entitlements/src/x.test.ts': IMPORT('@offscreen/db'),
    'packages/commerce/entitlements/src/x.stories.tsx': IMPORT('@offscreen/db'),
  },
  cases: [
    // schemas-pure
    {
      id: 'SP-P1 schemas file shape, safe',
      rule: 'schemas-pure',
      from: `${SP('sp1')}/dist/src/schemas.js`,
      to: [],
    },
    {
      id: 'SP-P2 schemas directory shape, safe',
      rule: 'schemas-pure',
      from: `${SP('sp2')}/dist/src/schemas/index.js`,
      to: [],
    },
    {
      id: 'SP-N1 file shape reaches db, drizzle, core, better-auth server root',
      rule: 'schemas-pure',
      from: `${SP('sp3')}/dist/src/schemas.js`,
      to: [DB_INDEX, DRIZZLE, 'fs', BETTER_AUTH_ROOT],
    },
    {
      id: 'SP-N2 directory shape reaches db and drizzle',
      rule: 'schemas-pure',
      from: `${SP('sp4')}/dist/src/schemas/index.js`,
      to: [DB_INDEX, DRIZZLE],
    },
    {
      id: 'SP-N3 source shape (src/schemas.ts)',
      rule: 'schemas-pure',
      from: `${SP('sp3')}/src/schemas.ts`,
      to: [DB_INDEX, DRIZZLE],
    },
    // NAMED EXPECTED GAP: the closure is the `src/schemas` path prefix only; a helper outside that
    // prefix (dist/src/shared.js) reaching db is not a schemas-pure violation.
    {
      id: 'SP-G EXPECTED GAP helper outside the schemas path reaches db',
      rule: 'schemas-pure',
      from: `${SP('sp5')}/dist/src/shared.js`,
      to: [],
    },
    {
      id: 'SP-P3 browser component importing ./schemas stays allowed',
      rule: 'browser-no-server',
      from: 'packages/web/w1/src/uses-schemas.ts',
      to: [],
    },
    // sql-free: schema closure (asserted independently of schemas-pure above)
    {
      id: 'SF-N1 schema closure file shape',
      rule: 'sql-free',
      from: `${SP('sp3')}/dist/src/schemas.js`,
      to: [DB_INDEX, DRIZZLE],
    },
    {
      id: 'SF-N2 schema closure directory shape',
      rule: 'sql-free',
      from: `${SP('sp4')}/dist/src/schemas/index.js`,
      to: [DB_INDEX, DRIZZLE],
    },
    {
      id: 'SF-P1 schema closure safe',
      rule: 'sql-free',
      from: `${SP('sp1')}/dist/src/schemas.js`,
      to: [],
    },
    // sql-free: browser root, overlap with browser-no-server asserted per rule name
    {
      id: 'SF-N3 browser root, db package',
      rule: 'sql-free',
      from: 'packages/web/w1/src/bad-db.ts',
      to: [DB_INDEX],
    },
    {
      id: 'SF-N3b overlap: same edge under browser-no-server',
      rule: 'browser-no-server',
      from: 'packages/web/w1/src/bad-db.ts',
      to: [DB_INDEX],
    },
    {
      id: 'SF-N4 browser root, drizzle-orm',
      rule: 'sql-free',
      from: 'packages/web/w1/src/bad-drizzle.ts',
      to: [DRIZZLE],
    },
    {
      id: 'SF-N4b overlap: same edge under browser-no-server',
      rule: 'browser-no-server',
      from: 'packages/web/w1/src/bad-drizzle.ts',
      to: [DRIZZLE],
    },
    {
      id: 'SF-N5 browser root, authn server root',
      rule: 'sql-free',
      from: 'packages/web/w1/src/bad-authn-root.ts',
      to: ['packages/platform/authn/dist/src/index.js'],
    },
    {
      id: 'SF-N6 browser root, authn ./db (/db/ path)',
      rule: 'sql-free',
      from: 'packages/web/w1/src/bad-authn-db.ts',
      to: ['packages/platform/authn/dist/src/db/tables.js'],
    },
    {
      id: 'SF-P2 browser server folder excluded',
      rule: 'sql-free',
      from: 'packages/web/w1/src/server/ok.ts',
      to: [],
    },
    {
      id: 'EX-P7 test file excluded (sql-free)',
      rule: 'sql-free',
      from: 'packages/web/w1/src/x.test.ts',
      to: [],
    },
    {
      id: 'EX-P8 stories file excluded (sql-free)',
      rule: 'sql-free',
      from: 'packages/web/w1/src/x.stories.tsx',
      to: [],
    },
    // sql-free: entitlements (only sql-free applies)
    {
      id: 'SF-P3 entitlements clean import',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/ok.ts',
      to: [],
    },
    {
      id: 'SF-N7 entitlements db package',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/bad-db.ts',
      to: [DB_INDEX],
    },
    {
      id: 'SF-N8 entitlements drizzle-orm',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/bad-drizzle.ts',
      to: [DRIZZLE],
    },
    {
      id: 'SF-N7b entitlements is not a browser root (no browser-no-server)',
      rule: 'browser-no-server',
      from: 'packages/commerce/entitlements/src/bad-db.ts',
      to: [],
    },
    {
      id: 'SF-P4 entitlements server folder excluded',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/server/ok.ts',
      to: [],
    },
    {
      id: 'EX-P9 entitlements test excluded (sql-free)',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/x.test.ts',
      to: [],
    },
    {
      id: 'EX-P10 entitlements stories excluded (sql-free)',
      rule: 'sql-free',
      from: 'packages/commerce/entitlements/src/x.stories.tsx',
      to: [],
    },
  ],
});

// --- workflow-deterministic -------------------------------------------------------------------
const WF = 'packages/domain/wf';
T07({
  name: 'workflow-deterministic',
  options: {},
  files: {
    ...DB_PKG,
    ...built(
      WF,
      '@offscreen/wf',
      null,
      {},
      {
        dependencies: dep(
          '@offscreen/db',
          'drizzle-orm',
          '@temporalio/activity',
          '@temporalio/workflow',
        ),
      },
    ),
    [`${WF}/src/workflows/ok.ts`]:
      "import '@temporalio/workflow';\nimport './helper';\n",
    [`${WF}/src/workflows/helper.ts`]: 'export const h = 1;\n',
    [`${WF}/src/workflows/bad-core.ts`]: IMPORT('node:fs'),
    [`${WF}/src/workflows/bad-activity-dir.ts`]: IMPORT('../activities/act'),
    [`${WF}/src/workflows/bad-db.ts`]: IMPORT('@offscreen/db'),
    [`${WF}/src/workflows/bad-drizzle.ts`]: IMPORT('drizzle-orm'),
    [`${WF}/src/workflows/bad-temporal-activity.ts`]: IMPORT(
      '@temporalio/activity',
    ),
    [`${WF}/src/flow.workflow.ts`]:
      "import '@offscreen/db';\nimport 'node:fs';\n",
    [`${WF}/src/workflows/x.test.ts`]:
      "import 'node:fs';\nimport '@offscreen/db';\n",
    [`${WF}/src/workflows/x.stories.tsx`]:
      "import 'node:fs';\nimport '@offscreen/db';\n",
    [`${WF}/src/activities/act.ts`]:
      "import 'node:fs';\nimport '@offscreen/db';\n",
    // Documented limit: the rule is a graph pre-check on workflow files only.
    [`${WF}/src/workflows/via-helper.ts`]: IMPORT('../lib/impure'),
    [`${WF}/src/lib/impure.ts`]: IMPORT('node:fs'),
  },
  cases: [
    {
      id: 'WD-P1 workflow imports workflow SDK and local helper',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/ok.ts`,
      to: [],
    },
    {
      id: 'WD-N1 node core module',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/bad-core.ts`,
      to: ['fs'],
    },
    {
      id: 'WD-N2 activities directory',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/bad-activity-dir.ts`,
      to: [`${WF}/src/activities/act.ts`],
    },
    {
      id: 'WD-N3 db package',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/bad-db.ts`,
      to: [DB_INDEX],
    },
    {
      id: 'WD-N4 drizzle-orm',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/bad-drizzle.ts`,
      to: [DRIZZLE],
    },
    {
      id: 'WD-N5 @temporalio/activity',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/bad-temporal-activity.ts`,
      to: [T_ACTIVITY],
    },
    {
      id: 'WD-N6 *.workflow.ts file shape',
      rule: 'workflow-deterministic',
      from: `${WF}/src/flow.workflow.ts`,
      to: [DB_INDEX, 'fs'],
    },
    {
      id: 'WD-P2 activity file is not a workflow file',
      rule: 'workflow-deterministic',
      from: `${WF}/src/activities/act.ts`,
      to: [],
    },
    {
      id: 'EX-P11 workflow test excluded',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/x.test.ts`,
      to: [],
    },
    {
      id: 'EX-P12 workflow stories excluded',
      rule: 'workflow-deterministic',
      from: `${WF}/src/workflows/x.stories.tsx`,
      to: [],
    },
    // NAMED EXPECTED GAP: a workflow importing a non-workflow helper that reaches node core is not
    // seen; the Temporal bundler and replay tests own transitive determinism.
    {
      id: 'WD-G EXPECTED GAP transitive helper outside workflow files',
      rule: 'workflow-deterministic',
      from: `${WF}/src/lib/impure.ts`,
      to: [],
    },
  ],
});

// --- testing-subpath-test-only, db-package-leaf, db-subpaths ----------------------------------
const C1 = 'packages/domain/c1';
const OS_TESTING = 'packages/foundation/object-storage/dist/testing.js';
const TP_INDEX = 'packages/foundation/temporal-payloads/dist/index.js';
const TP_TESTING = 'packages/foundation/temporal-payloads/dist/testing.js';
T07({
  name: 'protected entrypoints: testing subpath, db leaf, db subpaths',
  options: {},
  check(base) {
    for (const [from, to] of [
      [`${C1}/src/x.test.ts`, OS_TESTING],
      [`${C1}/src/tp-root.ts`, TP_INDEX],
      [`${C1}/test/tp-helper.ts`, TP_TESTING],
    ])
      assert.ok(base.deps[from]?.includes(to), `${from} resolves to ${to}`);
  },
  files: {
    ...X,
    ...built(
      'packages/foundation/temporal-payloads',
      '@offscreen/temporal-payloads',
      { '.': './dist/index.js', './testing': './dist/testing.js' },
      {
        'dist/index.js': 'export const p = 1;\n',
        'dist/testing.js': 'export const t = 1;\n',
      },
    ),
    [`${C1}/src/tp-root.ts`]: IMPORT('@offscreen/temporal-payloads'),
    [`${C1}/src/tp-prod.ts`]: IMPORT('@offscreen/temporal-payloads/testing'),
    [`${C1}/test/tp-helper.ts`]: IMPORT('@offscreen/temporal-payloads/testing'),
    ...DB_PKG,
    ...CONFIG_PKG,
    ...built(
      'packages/foundation/object-storage',
      '@offscreen/object-storage',
      {
        '.': './dist/src/index.js',
        './testing': './dist/testing.js',
      },
      {
        'dist/src/index.js': 'export const o = 1;\n',
        'dist/testing.js': 'export const t = 1;\n',
      },
    ),
    'packages/foundation/db/package.json': pkgJson(
      '@offscreen/db',
      DB_EXPORTS,
      {
        dependencies: dep('@offscreen/config', '@offscreen/x'),
      },
    ),
    [`packages/foundation/db/src/ok.ts`]:
      "import '@offscreen/config';\nimport './own';\nimport '../../config/dist/src/index.js';\n",
    [`packages/foundation/db/src/own.ts`]: 'export const o = 1;\n',
    [`packages/foundation/db/src/bad.ts`]: IMPORT('@offscreen/x'),
    [`packages/foundation/db/src/leaf.test.ts`]: IMPORT('@offscreen/x'),
    [`${C1}/package.json`]: pkgJson('@offscreen/c1', null, {
      dependencies: dep(
        '@offscreen/db',
        '@offscreen/object-storage',
        '@offscreen/temporal-payloads',
      ),
    }),
    [`${C1}/src/prod.ts`]: IMPORT('@offscreen/object-storage/testing'),
    [`${C1}/src/root.ts`]: IMPORT('@offscreen/object-storage'),
    [`${C1}/src/x.test.ts`]: IMPORT('@offscreen/object-storage/testing'),
    [`${C1}/src/x.stories.tsx`]: IMPORT('@offscreen/object-storage/testing'),
    [`${C1}/test/helper.ts`]: IMPORT('@offscreen/object-storage/testing'),
    [`${C1}/src/db-ok.ts`]:
      "import '@offscreen/db';\nimport '@offscreen/db/migrate';\n",
    [`${C1}/src/db-extra.ts`]: IMPORT('@offscreen/db/extra'),
    [`${C1}/src/db-unexported.ts`]: IMPORT('@offscreen/db/schema'),
    [`${C1}/src/db-rel.ts`]: IMPORT('../../../foundation/db/dist/src/extra.js'),
  },
  cases: [
    {
      id: 'TS-P1 root import',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/root.ts`,
      to: [],
    },
    {
      id: 'TS-N1 production imports ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/prod.ts`,
      to: ['packages/foundation/object-storage/dist/testing.js'],
    },
    {
      id: 'TS-P2 *.test.ts may import ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/x.test.ts`,
      to: [],
    },
    {
      id: 'TS-P3 stories may import ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/x.stories.tsx`,
      to: [],
    },
    {
      id: 'TS-P4 test/ tree may import ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/test/helper.ts`,
      to: [],
    },
    {
      id: 'TP-P1 temporal-payloads root import',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/tp-root.ts`,
      to: [],
    },
    {
      id: 'TP-N1 production imports temporal-payloads ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/src/tp-prod.ts`,
      to: [TP_TESTING],
      severity: 'error',
    },
    {
      id: 'TP-P2 test tree may import temporal-payloads ./testing',
      rule: 'testing-subpath-test-only',
      from: `${C1}/test/tp-helper.ts`,
      to: [],
    },
    {
      id: 'DL-P1 db src imports config and itself',
      rule: 'db-package-leaf',
      from: 'packages/foundation/db/src/ok.ts',
      to: [],
    },
    {
      id: 'DL-N1 db src imports another workspace',
      rule: 'db-package-leaf',
      from: 'packages/foundation/db/src/bad.ts',
      to: ['packages/domain/x/dist/src/index.js'],
    },
    {
      id: 'DL-P2 test file inside db/src is excluded',
      rule: 'db-package-leaf',
      from: 'packages/foundation/db/src/leaf.test.ts',
      to: [],
    },
    {
      id: 'DS-P1 exported . and ./migrate',
      rule: 'db-subpaths',
      from: `${C1}/src/db-ok.ts`,
      to: [],
    },
    {
      id: 'DS-N1 exported extra subpath',
      rule: 'db-subpaths',
      from: `${C1}/src/db-extra.ts`,
      to: ['packages/foundation/db/dist/src/extra.js'],
    },
    {
      id: 'DS-N2 relative import of a db dist file',
      rule: 'db-subpaths',
      from: `${C1}/src/db-rel.ts`,
      to: ['packages/foundation/db/dist/src/extra.js'],
    },
    // A non-exported subpath is the no-unresolvable path, not db-subpaths.
    {
      id: 'DS-P2 non-exported subpath is not a db-subpaths hit',
      rule: 'db-subpaths',
      from: `${C1}/src/db-unexported.ts`,
      to: [],
    },
    {
      id: 'DS-N3 non-exported subpath is refused by no-unresolvable',
      rule: 'no-unresolvable',
      from: `${C1}/src/db-unexported.ts`,
      to: ['@offscreen/db/schema'],
      severity: 'error',
    },
  ],
});

// --- restricted subpath: @offscreen/usage/composition -----------------------------------------
const COMPOSITION = 'packages/commerce/usage/dist/src/composition/index.js';
const USAGE_DEP = dep('@offscreen/usage');
const BY_NAME = IMPORT('@offscreen/usage/composition');
const compositionAllowed = [
  'packages/domain/story-play/src/index.ts',
  'packages/domain/story-play/test/index.test.ts',
  'packages/commerce/usage/src/own.ts',
  'packages/commerce/usage/test/own.test.ts',
];
const compositionRefused = [
  'packages/domain/other/src/index.ts',
  'packages/domain/other/test/index.test.ts',
  'apps/api/src/index.ts',
  'apps/api/test/index.test.ts',
];
T07({
  name: 'restricted subpath: usage composition importers',
  options: {},
  check(base) {
    for (const from of compositionAllowed)
      assert.ok(
        base.deps[from]?.includes(COMPOSITION),
        `${from} resolves to ${COMPOSITION}`,
      );
  },
  files: {
    ...built(
      'packages/commerce/usage',
      '@offscreen/usage',
      {
        '.': './dist/src/index.js',
        './composition': './dist/src/composition/index.js',
      },
      {
        'dist/src/index.js': 'export const u = 1;\n',
        'dist/src/composition/index.js': 'export const c = 1;\n',
      },
    ),
    'packages/commerce/usage/src/own.ts': IMPORT(
      '../dist/src/composition/index.js',
    ),
    'packages/commerce/usage/test/own.test.ts': IMPORT(
      '../dist/src/composition/index.js',
    ),
    'packages/domain/story-play/package.json': pkgJson(
      '@offscreen/story-play',
      null,
      { dependencies: USAGE_DEP },
    ),
    'packages/domain/story-play/src/index.ts': BY_NAME,
    'packages/domain/story-play/test/index.test.ts': BY_NAME,
    'packages/domain/other/package.json': pkgJson('@offscreen/other', null, {
      dependencies: USAGE_DEP,
    }),
    'packages/domain/other/src/index.ts': BY_NAME,
    'packages/domain/other/src/root.ts': IMPORT('@offscreen/usage'),
    'packages/domain/other/test/index.test.ts': BY_NAME,
    'apps/api/package.json': pkgJson('@offscreen/api', null, {
      dependencies: USAGE_DEP,
    }),
    'apps/api/src/index.ts': BY_NAME,
    'apps/api/test/index.test.ts': BY_NAME,
  },
  cases: [
    ...compositionAllowed.map((from) => ({
      id: `UC-P ${from}`,
      rule: 'usage-composition-importers',
      from,
      to: [],
    })),
    {
      id: 'UC-P root export stays open',
      rule: 'usage-composition-importers',
      from: 'packages/domain/other/src/root.ts',
      to: [],
    },
    ...compositionRefused.map((from) => ({
      id: `UC-N ${from}`,
      rule: 'usage-composition-importers',
      from,
      to: [COMPOSITION],
      severity: 'error',
    })),
  ],
});

// --- computed vs literal specifiers -----------------------------------------------------------
const CS = 'packages/domain/cs';
T07({
  name: 'computed specifiers are not seen; literal dynamic import and require are followed',
  options: {},
  files: {
    ...built(
      'packages/domain/nodist2',
      '@offscreen/nodist2',
      { '.': './dist/src/index.js' },
      {},
    ),
    [`${CS}/package.json`]: pkgJson('@offscreen/cs', null, {
      devDependencies: { 'ext-dev': stub('ext-dev', 3) },
    }),
    [`${CS}/src/lit-import.ts`]:
      "export const load = () => import('missing-literal-import');\n",
    [`${CS}/src/lit-require.ts`]:
      "const m = require('ext-dev');\nexport default m;\n",
    [`${CS}/src/lit-require.cjs`]:
      "module.exports = require('missing-literal-require-cjs');\n",
    [`${CS}/src/computed-import.ts`]:
      "const spec = 'missing-computed-import';\nexport const load = () => import(spec);\n",
    [`${CS}/src/computed-template.ts`]:
      "const n = 'x';\nexport const load = () => import(`missing-${n}`);\n",
    [`${CS}/src/computed-require.ts`]:
      "const spec = 'ext-dev';\nconst m = require(spec);\nexport default m;\n",
    [`${CS}/src/computed-require.cjs`]:
      "const spec = 'missing-computed-require-cjs';\nmodule.exports = require(spec);\n",
  },
  check(base) {
    for (const f of [
      'computed-import.ts',
      'computed-template.ts',
      'computed-require.ts',
      'computed-require.cjs',
    ])
      assert.deepEqual(
        base.deps[`${CS}/src/${f}`],
        [],
        `${f}: computed specifier records no edge (documented miss)`,
      );
    for (const f of ['lit-import.ts', 'lit-require.ts', 'lit-require.cjs'])
      assert.ok(
        base.deps[`${CS}/src/${f}`]?.length === 1,
        `${f}: literal specifier is recorded as an edge`,
      );
  },
  cases: [
    {
      id: 'CS-N1 literal import() is followed',
      rule: 'no-unresolvable',
      from: `${CS}/src/lit-import.ts`,
      to: ['missing-literal-import'],
    },
    {
      id: 'CS-N2 literal require() in .ts is followed',
      rule: 'no-dev-dep-in-production',
      from: `${CS}/src/lit-require.ts`,
      to: [EXT('ext-dev')],
    },
    {
      id: 'CS-N3 literal require() in .cjs is followed',
      rule: 'no-unresolvable',
      from: `${CS}/src/lit-require.cjs`,
      to: ['missing-literal-require-cjs'],
    },
    // NAMED EXPECTED GAPS: dependency-cruiser records literal specifiers only; D01-06's ESLint rule
    // refuses computed import(x) and require(x).
    {
      id: 'CS-G1 EXPECTED GAP computed import(x)',
      rule: 'no-unresolvable',
      from: `${CS}/src/computed-import.ts`,
      to: [],
    },
    {
      id: 'CS-G2 EXPECTED GAP computed template import()',
      rule: 'no-unresolvable',
      from: `${CS}/src/computed-template.ts`,
      to: [],
    },
    {
      id: 'CS-G3 EXPECTED GAP computed require(x) in .ts',
      rule: 'no-dev-dep-in-production',
      from: `${CS}/src/computed-require.ts`,
      to: [],
    },
    {
      id: 'CS-G4 EXPECTED GAP computed require(x) in .cjs',
      rule: 'no-unresolvable',
      from: `${CS}/src/computed-require.cjs`,
      to: [],
    },
  ],
});

// --- T07a coverage: every workspace with tracked source is reached by a lint:deps glob ---------
const SOURCE_FILE = /\.(ts|tsx|js|mjs|cjs)$/;

function expandBraces(glob) {
  const m = /\{([^{}]*)\}/.exec(glob);
  if (!m) return [glob];
  return m[1]
    .split(',')
    .flatMap((alt) =>
      expandBraces(
        glob.slice(0, m.index) + alt + glob.slice(m.index + m[0].length),
      ),
    );
}

// A tracked file is analysed when a glob matches the file or one of its ancestor directories
// (depcruise treats a directory argument as everything beneath it).
function isCovered(file, globs) {
  const parts = file.split('/');
  return globs.some((g) =>
    parts.some((_, i) => path.matchesGlob(parts.slice(0, i + 1).join('/'), g)),
  );
}

function findUncoveredWorkspaces(workspaceDirs, trackedFiles, globs) {
  const expanded = globs.flatMap(expandBraces);
  return workspaceDirs.filter((dir) => {
    const source = trackedFiles.filter(
      (f) =>
        f.startsWith(`${dir}/`) &&
        SOURCE_FILE.test(f) &&
        !f.endsWith('.d.ts') &&
        !/(^|\/)(dist|node_modules)\//.test(f),
    );
    return source.length > 0 && !source.some((f) => isCovered(f, expanded));
  });
}

test('T07a coverage: omitted source workspace is reported, source-free workspace passes', () => {
  const globs = ['packages/*/*/{src,test}', 'apps/*/{app,src}'];
  const tracked = [
    'packages/domain/a/src/x.ts',
    'packages/domain/a/dist/y.js',
    'packages/domain/cfg/src/types.d.ts',
    'packages/domain/cfg/README.md',
    'packages/domain/lost/lib/z.ts',
    'tools/omitted/src/q.ts',
    'tools/omitted/dist/ignored.js',
  ];
  assert.deepEqual(
    findUncoveredWorkspaces(
      [
        'packages/domain/a',
        'packages/domain/cfg',
        'packages/domain/lost',
        'tools/omitted',
        'tools/empty',
      ],
      tracked,
      globs,
    ),
    ['packages/domain/lost', 'tools/omitted'],
  );
});

test('T07a coverage: the real repository analyses every workspace with tracked source', () => {
  const run = (cmd, args) => {
    const r = spawnSync(cmd, args, {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(r.status, 0, `${cmd} ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const dirs = JSON.parse(run('pnpm', ['-r', 'ls', '--depth', '-1', '--json']))
    .map((w) => path.relative(repoRoot, w.path).split(path.sep).join('/'))
    .filter((d) => d !== '');
  const tracked = run('git', ['ls-files']).split('\n').filter(Boolean);
  const script = JSON.parse(
    readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
  ).scripts['lint:deps'];
  const globs = [
    ...script.slice(0, script.indexOf('--config')).matchAll(/"([^"]+)"/g),
  ].map((m) => m[1]);
  assert.ok(globs.length > 0, 'lint:deps globs parsed');
  assert.ok(dirs.length > 0, 'workspace list obtained');
  assert.deepEqual(findUncoveredWorkspaces(dirs, tracked, globs), []);
});

const require_ = createRequire(import.meta.url);
test('retired-identity fixtures name every retired workspace and db subpath of the config', () => {
  const rule = require_('./../../.dependency-cruiser.cjs').forbidden.find(
    (r) => r.name === 'retired-identity',
  );
  const sources = rule.to.path.join('\n');
  const names = new Set(
    [...sources.matchAll(/@offscreen\/\(([^)]*)\)\(\/\|\$\)/g)].flatMap((m) =>
      m[1].split('|'),
    ),
  );
  const dbs = new Set(
    [...sources.matchAll(/@offscreen\/db\/\(([^)]*)\)\$/g)].flatMap((m) =>
      m[1].split('|'),
    ),
  );
  assert.deepEqual(
    [...names].sort(),
    [...RETIRED_NAMES, 'game'].sort(),
    'every retired workspace name has a fixture (game: RI-G)',
  );
  assert.deepEqual([...dbs].sort(), [...RETIRED_DB].sort());
});

test('entitlements stays a leaf: no workspace or SQL dependency, so direct-edge sql-free covers its closure', () => {
  const manifest = JSON.parse(
    readFileSync(
      path.join(repoRoot, 'packages/commerce/entitlements/package.json'),
      'utf8',
    ),
  );
  // Runtime fields only: production source cannot import a devDependency (no-dev-dep-in-production).
  const fields = ['dependencies', 'peerDependencies', 'optionalDependencies'];
  const sql = new Set([
    'drizzle-orm',
    'pg',
    'postgres',
    '@neondatabase/serverless',
  ]);
  for (const field of fields) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
      assert.ok(
        !String(spec).startsWith('workspace:') &&
          !name.startsWith('@offscreen/'),
        `${field} adds workspace dependency ${name}: extend sql-free to the transitive closure first`,
      );
      assert.ok(!sql.has(name), `${field} adds SQL dependency ${name}`);
    }
  }
});

// Manifest-only @offscreen/db contracts: refused without any source import.
function dbManifestProblems(manifest) {
  const problems = [];
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ])
    for (const name of Object.keys(manifest[field] ?? {}))
      if (
        name.startsWith('@offscreen/') &&
        !(field === 'devDependencies' && name === '@offscreen/config')
      )
        problems.push(`${field} declares ${name}`);
  const keys = Object.keys(manifest.exports ?? {}).sort();
  if (keys.join() !== ['.', './migrate'].join())
    problems.push(`exports are ${keys.join(' ')}`);
  return problems;
}

test('db manifest declares no workspace package but config (dev) and exports only . and ./migrate', () => {
  const manifest = JSON.parse(
    readFileSync(
      path.join(repoRoot, 'packages/foundation/db/package.json'),
      'utf8',
    ),
  );
  assert.deepEqual(dbManifestProblems(manifest), []);
  const declare = (field, name) => ({
    ...manifest,
    [field]: { ...manifest[field], [name]: 'workspace:*' },
  });
  const withExports = (exports) => ({ ...manifest, exports });
  const withoutMigrate = { '.': manifest.exports['.'] };
  for (const [label, mutated, expected] of [
    ...[
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ].map((field) => [
      `workspace package in ${field}`,
      declare(field, '@offscreen/x'),
      [`${field} declares @offscreen/x`],
    ]),
    ...['dependencies', 'peerDependencies', 'optionalDependencies'].map(
      (field) => [
        `config in ${field}`,
        declare(field, '@offscreen/config'),
        [`${field} declares @offscreen/config`],
      ],
    ),
    [
      'alias export onto an allowed target',
      withExports({ ...manifest.exports, './alias': manifest.exports['.'] }),
      ['exports are . ./alias ./migrate'],
    ],
    ['missing export', withExports(withoutMigrate), ['exports are .']],
  ])
    assert.deepEqual(dbManifestProblems(mutated), expected, label);
});

// --- domain packages are framework-free --------------------------------------------------------
const NEST = EXTP('@nestjs/common', 'nestjs-common');
const NEST_DEP = (depth) => ({
  dependencies: { '@nestjs/common': stub('nestjs-common', depth) },
});
T07({
  name: 'domain packages import no NestJS',
  options: {},
  files: {
    'fixtures/stubs/nestjs-common/package.json': {
      name: '@nestjs/common',
      version: '1.0.0',
      main: 'index.js',
    },
    'fixtures/stubs/nestjs-common/index.js': 'module.exports = {};\n',
    'packages/domain/d1/package.json': pkgJson(
      '@offscreen/d1',
      null,
      NEST_DEP(3),
    ),
    'packages/domain/d1/src/framework.ts': IMPORT('@nestjs/common'),
    'packages/domain/d1/test/framework.test.ts': IMPORT('@nestjs/common'),
    'packages/domain/d1/src/plain.ts': 'export const p = 1;\n',
    'packages/domain/d2/package.json': pkgJson('@offscreen/d2', null),
    'packages/domain/d2/src/undeclared.ts': IMPORT('@nestjs/core'),
    'packages/platform/p1/package.json': pkgJson(
      '@offscreen/p1',
      null,
      NEST_DEP(3),
    ),
    'packages/platform/p1/src/module.ts': IMPORT('@nestjs/common'),
  },
  cases: [
    ...['src/framework.ts', 'test/framework.test.ts'].map((file) => ({
      id: `NJ-N ${file}`,
      rule: 'domain-no-nestjs',
      from: `packages/domain/d1/${file}`,
      to: [NEST],
      severity: 'error',
    })),
    {
      id: 'NJ-N unresolved specifier',
      rule: 'domain-no-nestjs',
      from: 'packages/domain/d2/src/undeclared.ts',
      to: ['@nestjs/core'],
      severity: 'error',
    },
    {
      id: 'NJ-P domain without the framework',
      rule: 'domain-no-nestjs',
      from: 'packages/domain/d1/src/plain.ts',
      to: [],
    },
    {
      id: 'NJ-P other families keep it',
      rule: 'domain-no-nestjs',
      from: 'packages/platform/p1/src/module.ts',
      to: [],
    },
  ],
});
