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

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dependency-rules-fixtures');
const depcruiseBin = path.join(repoRoot, 'node_modules', '.bin', 'depcruise');
const configPath = path.join(repoRoot, '.dependency-cruiser.cjs');

const workspaces = [];
const results = [];

function write(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
}

/**
 * files: { 'relative/path': string | object }; package.json manifests are objects.
 * Returns { root, run(), cleanup() }.
 */
export function createWorkspace(files, { globs = ['packages/*/*/{src,test}'] } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'dep-rules-'));
  workspaces.push(root);
  write(path.join(root, 'package.json'), { name: 'fixture-root', private: true });
  write(path.join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n  - 'tools/*'\n  - 'packages/*/*'\n");
  cpSync(configPath, path.join(root, '.dependency-cruiser.cjs'));
  cpSync(fixturesDir, path.join(root, 'fixtures'), { recursive: true });
  for (const [rel, content] of Object.entries(files)) write(path.join(root, rel), content);
  const install = spawnSync(
    'pnpm',
    ['install', '--offline', '--no-frozen-lockfile', '--ignore-scripts', '--config.confirmModulesPurge=false'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(install.status, 0, `offline install failed:\n${install.stdout}\n${install.stderr}`);
  return {
    root,
    run() {
      const r = spawnSync(
        depcruiseBin,
        [...globs, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
        { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
      const report = JSON.parse(r.stdout);
      return {
        status: r.status,
        violations: report.summary.violations.map((v) => ({
          rule: v.rule.name,
          from: v.from,
          to: v.to,
        })),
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
  const manifest = { name: '@offscreen/consumer', version: '0.0.0', type: 'module' };
  if (depField) manifest[depField] = { '@offscreen/x': 'workspace:*' };
  return {
    ...X_FILES,
    'packages/domain/consumer/package.json': manifest,
    [`packages/domain/consumer/${importFile}`]: "import { x } from '@offscreen/x';\nexport const y = x;\n",
  };
}

const PROD = 'src/index.ts';
const TEST = 'test/index.test.ts';

// expectRefused: the G-ISO requirement. `observed` is what depcruise actually does today.
const gIso = [
  { id: 'P', label: 'dependencies', files: consumer('dependencies', PROD), expectRefused: false },
  { id: 'N1', label: 'undeclared, production', files: consumer(null, PROD), expectRefused: true },
  { id: 'N2', label: 'undeclared, test file', files: consumer(null, TEST), expectRefused: true },
  { id: 'N3a', label: 'devDependencies only', files: consumer('devDependencies', PROD), expectRefused: true },
  { id: 'N3b', label: 'optionalDependencies only', files: consumer('optionalDependencies', PROD), expectRefused: true },
  { id: 'N4', label: 'peerDependencies', files: consumer('peerDependencies', PROD), expectRefused: false },
];

// Observed behavior is pinned per case. Where it differs from the G-ISO requirement it is a
// named expected gap: a native fix flips that assertion (and Branch A of D01-07 applies).
const observedGaps = new Map(); // id -> { refused:boolean } filled after run

for (const c of gIso) {
  test(`G-ISO ${c.id}: ${c.label}`, () => {
    const ws = createWorkspace(c.files);
    try {
      const { violations } = ws.run();
      const hits = violations.filter((v) => v.to === X_RESOLVED || v.to.includes('@offscreen/x'));
      const refused = violations.length > 0;
      results.push({
        case: c.id,
        label: c.label,
        observed: refused ? 'refused' : 'resolved',
        rule: refused ? [...new Set(violations.map((v) => v.rule))].join(',') : '-',
        to: refused ? [...new Set(violations.map((v) => v.to))].join(',') : X_RESOLVED,
        required: c.expectRefused ? 'refused' : 'resolved',
      });
      observedGaps.set(c.id, { refused, violations, hits });
      if (c.id === 'P' || c.id === 'N4') {
        assert.deepEqual(violations, [], `${c.id} must resolve with no violation`);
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
    assert.deepEqual(o.violations, [], `${id}: expected gap closed natively; flip to a refusal assertion`);
  }
});

after(() => {
  const rows = results.sort((a, b) => a.case.localeCompare(b.case));
  const refusalOk = ['N1', 'N2', 'N3a', 'N3b'].every((id) => rows.find((r) => r.case === id)?.observed === 'refused');
  const resolveOk = ['P', 'N4'].every((id) => rows.find((r) => r.case === id)?.observed === 'resolved');
  console.log('\nG-ISO result table');
  console.table(rows);
  console.log(`G-ISO ${refusalOk && resolveOk ? 'PASS' : 'FAIL'}`);
});
