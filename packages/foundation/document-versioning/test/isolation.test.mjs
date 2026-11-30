// DV-E1-04 T02 (DV-A5 isolation): the grouped leaf is a workspace but is in no app build/runtime/production closure,
// no dev-sync target, and no app manifest names it. Existing lockfile rebuild semantics are unchanged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DocumentVersioning } from '../dist/index.js';
import { DOC, createMemoryOrigin, keyOf, largeBody, mdRecord } from './fixtures/memory-origin.mjs';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..');
const load = (rel) => import(pathToFileURL(resolve(repoRoot, rel)).href);
const graph = await load('infra/images/common/workspace-graph.mjs');
const sync = await load('infra/images/development/sync-plan.mjs');
const production = await load('infra/images/release/production-workspace-closure.mjs');

const LEAF = 'packages/foundation/document-versioning';
const NAME = '@offscreen/document-versioning';
const APPS = { api: 'apps/api', 'game-authority': 'apps/game-authority', worker: 'apps/worker', web: 'apps/web' };

test('workspaceDirectoryForPath identifies the grouped leaf and not a sibling prefix', () => {
  assert.equal(graph.workspaceDirectoryForPath(repoRoot, LEAF), LEAF);
  assert.equal(graph.workspaceDirectoryForPath(repoRoot, `${LEAF}/src/x.ts`), LEAF);
  assert.equal(graph.workspaceDirectoryForPath(repoRoot, `${LEAF}-other/src/x.ts`), null);
});

test('the four actual app identifiers are the helper images and map to real manifests', () => {
  assert.deepEqual([...graph.RUNTIME_IMAGES].sort(), Object.keys(APPS).sort());
  for (const [image, app] of Object.entries(APPS)) {
    assert.equal(graph.IMAGE_APP[image], app);
    const manifest = JSON.parse(readFileSync(resolve(repoRoot, app, 'package.json'), 'utf8'));
    assert.equal(manifest.name, `@offscreen/${image}`);
  }
});

for (const mode of ['build', 'runtime']) {
  test(`no app ${mode} closure includes the leaf`, () => {
    const g = graph.workspaceGraph(repoRoot, mode);
    assert.deepEqual(Object.keys(g).sort(), Object.keys(APPS).sort());
    for (const [image, app] of Object.entries(APPS)) {
      const closure = graph.workspaceClosure(repoRoot, app, { mode });
      assert.ok(closure.length > 0 && closure.includes(app), `${image} closure is non-empty`);
      assert.equal(closure.includes(LEAF), false, `${image}/${mode}`);
      assert.deepEqual(g[image], closure);
      // Prove the check can discriminate: the same helper does list real members.
      assert.ok(closure.every((dir) => graph.workspaceDirectoryForPath(repoRoot, dir) === dir));
    }
  });
}

test('productionWorkspaceClosure excludes the leaf for every app', () => {
  for (const app of Object.values(APPS)) {
    const closure = production.productionWorkspaceClosure(repoRoot, app);
    assert.equal(closure.includes(LEAF), false, app);
    assert.deepEqual(closure, graph.workspaceClosure(repoRoot, app, { mode: 'runtime' }));
  }
});

test('the leaf is itself a resolvable closure root (so exclusion is meaningful, not an unknown path)', () => {
  for (const mode of ['build', 'runtime']) {
    assert.ok(graph.workspaceClosure(repoRoot, LEAF, { mode }).includes(LEAF));
  }
});

test('resolveDevSync: leaf source is rebuild with no images and no workloads; lockfile keeps its rebuild semantics', () => {
  const leaf = sync.resolveDevSync(`${LEAF}/src/x.ts`, repoRoot);
  assert.equal(leaf.mode, 'rebuild');
  assert.notEqual(leaf.mode, 'none');
  assert.deepEqual(leaf.images, []);
  assert.deepEqual(leaf.workloads, []);

  const lock = sync.resolveDevSync('pnpm-lock.yaml', repoRoot);
  assert.equal(lock.mode, 'rebuild');
  assert.deepEqual(lock.images, [...graph.RUNTIME_IMAGES]);
  assert.deepEqual(lock.workloads, sync.imagesToDevWorkloads(lock.images));
  assert.ok(lock.workloads.length > 0);
});

test('no app manifest names the leaf in any dependency field', () => {
  for (const app of Object.values(APPS)) {
    const text = readFileSync(resolve(repoRoot, app, 'package.json'), 'utf8');
    assert.equal(text.includes(NAME), false, app);
    const manifest = JSON.parse(text);
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      assert.equal(Object.hasOwn(manifest[field] ?? {}, NAME), false, `${app} ${field}`);
    }
  }
});

test('identical logical bytes in two scopes grant no access: an empty store reads missing and the other store sees nothing', async () => {
  const full = createMemoryOrigin();
  const empty = createMemoryOrigin();
  const owner = new DocumentVersioning(full.store);
  const g1 = mdRecord(DOC, 1, null, largeBody(0));
  assert.deepEqual(await owner.create({ documentId: DOC, content: { kind: 'markdown', body: largeBody(0) } }), g1.ref);
  full.resetTrace();

  const stranger = new DocumentVersioning(empty.store);
  await assert.rejects(stranger.read(g1.ref), (e) => e.code === 'missing');
  assert.deepEqual(full.trace, [], 'the other scope saw zero operations');
  assert.ok(empty.trace.length > 0 && empty.trace.every((t) => t.op === 'get'));
  assert.deepEqual(empty.ops(), [`get ${keyOf(g1.ref)}`]);
  assert.equal(empty.map.size, 0, 'reading wrote nothing');
});
