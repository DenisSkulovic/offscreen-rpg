import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertBundleResources,
  assertComposition,
  assertLockfileComposition,
  compileBundle,
  resolveComposition,
} from '../dist/build-bundle.js';
import { createSyntheticPlugin } from '../dist/models/synthetic.js';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const anchor = path.join(dist, 'build-bundle.js');
const workflowsPath = path.join(dist, 'workloads', 'storyteller', 'workflow.js');
const composition = resolveComposition(anchor);
const lock = readFileSync(path.join(composition.workspaceRoot, 'pnpm-lock.yaml'), 'utf8');
const realRoot = (p) => realpathSync(p);
const swap = (map, name, patch) => ({ ...map, [name]: { ...map[name], ...patch } });

test('installed composition and lockfile identity are admitted', () => {
  assertComposition(composition);
  const key = assertLockfileComposition(lock);
  assert.match(key, /^2\.0\.0\(@ai-sdk\/mcp@2\.0\.66/);
  assert.equal(composition.app['@temporalio/vercel-ai-sdk'].root, composition.core['@temporalio/vercel-ai-sdk'].root);
});

test('comparator rejects wrong pin and distinct instances', () => {
  assert.throws(() => assertComposition({ ...composition, app: swap(composition.app, 'ai', { version: '7.0.184' }) }), /pin-mismatch/);
  assert.throws(() => assertComposition({ ...composition, core: swap(composition.core, 'zod', { root: '/other/zod' }) }), /instance-mismatch:zod/);
  assert.throws(() => assertComposition({ ...composition, core: swap(composition.core, 'ai', { root: '/other/ai' }) }), /instance-mismatch:ai/);
  assert.throws(
    () => assertComposition({ ...composition, core: swap(composition.core, '@temporalio/vercel-ai-sdk', { root: '/other/plugin' }) }),
    /plugin-instance-mismatch/,
  );
  assert.throws(() => assertComposition({ ...composition, plugin: swap(composition.plugin, 'long', { root: '/other/long' }) }), /instance-mismatch:long/);
});

test('lockfile comparator rejects a distinct plugin snapshot or peer resolution', () => {
  const key = assertLockfileComposition(lock);
  const core = lock.indexOf('  packages/ai/agent-core:');
  const changed = lock.slice(0, core) + lock.slice(core).replace(key, key.replace('long@5.3.2', 'long@5.3.1'));
  assert.throws(() => assertLockfileComposition(changed), /lockfile-plugin-snapshot-mismatch/);
  const peer = lock.slice(0, core) + lock.slice(core).replace('version: 7.0.183(zod@4.6.7)', 'version: 7.0.183(zod@4.6.5)');
  assert.throws(() => assertLockfileComposition(peer), /lockfile-/);
  assert.throws(() => assertLockfileComposition(lock.replace('  apps/agent-worker:', '  apps/other:')), /importer-missing/);
});

test('real compile with plugin: resources admitted, hook composed, bytes match receipt', async () => {
  const plugin = createSyntheticPlugin();
  assert.deepEqual(Object.keys(plugin.activities).sort(), ['invokeEmbeddingModel', 'invokeModel', 'invokeModelStreaming']);
  const compiled = await compileBundle({ workflowsPath, plugins: [plugin] });
  assertBundleResources(composition, compiled.resources);
  const receipt = JSON.parse(readFileSync(path.join(dist, 'bundle-receipt.json'), 'utf8'));
  const bytes = readFileSync(path.join(dist, 'workflow-bundle.js'));
  assert.equal(receipt.format, 1);
  assert.match(receipt.bundleSha256, /^[0-9a-f]{64}$/);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.bundleSha256);
  assert.equal(bytes.length, receipt.bundleBytes);
  assert.equal(createHash('sha256').update(compiled.code).digest('hex'), receipt.bundleSha256);
  assert.equal(receipt.pins.ai, '7.0.183');
  assert.equal(receipt.pins['@temporalio/vercel-ai-sdk'], '2.0.0');
  assert.equal(JSON.stringify(receipt).includes(composition.workspaceRoot), false);
  assert.equal(compiled.resources.some((r) => /[\\/]fixtures?[\\/]/.test(r.path)), false);
});

test('hook omitted or substituted resources fail before a receipt', async () => {
  const compiled = await compileBundle({ workflowsPath, plugins: [] });
  assert.throws(() => assertBundleResources(composition, compiled.resources), /plugin-bundler-hook-not-applied|bundle-missing/);
  const good = await compileBundle({ workflowsPath, plugins: [createSyntheticPlugin()] });
  const aiRoot = composition.app.ai.root;
  const second = good.resources.concat([{ path: '/elsewhere/node_modules/ai/dist/index.mjs' }]);
  const describe = (resource) => {
    if (resource.startsWith('/elsewhere/')) return { name: 'ai', root: '/elsewhere/node_modules/ai' };
    const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(resource);
    if (m === null) return null;
    const root = realRoot(m[1]);
    const name = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).name;
    return { name, root };
  };
  assert.throws(() => assertBundleResources(composition, second, describe), /bundle-instance-mismatch:ai/);
  const withoutCoreGenerate = good.resources.filter((r) => !r.path.endsWith(path.join('dist', 'loop', 'generate.js')));
  assert.throws(() => assertBundleResources(composition, withoutCoreGenerate), /bundle-missing:core-generate/);
  const fixture = good.resources.concat([{ path: path.join(composition.coreRoot, 'test', 'fixtures', 'model.mjs') }]);
  assert.throws(() => assertBundleResources(composition, fixture), /forbidden-resource/);
});

test('prebuilt worker and replay options keep codePath without workflowsPath', () => {
  const plugin = createSyntheticPlugin();
  const codePath = path.join(dist, 'workflow-bundle.js');
  for (const configure of [
    (o) => plugin.configureWorker(o),
    (o) => plugin.configureReplayWorker(o),
  ]) {
    const out = configure({ workflowBundle: { codePath }, taskQueue: 'q' });
    assert.deepEqual(out.workflowBundle, { codePath });
    assert.equal(out.workflowsPath, undefined);
  }
});

test('bundle requires the pure developer profile and rejects Node-only developer modules', async () => {
  const good = await compileBundle({ workflowsPath, plugins: [createSyntheticPlugin()] });
  assert.equal(composition.profileEntry.endsWith(path.join('dist', 'profile.js')), true);
  assert.equal(good.resources.some((r) => r.path === composition.profileEntry), true);
  assertBundleResources(composition, good.resources);
  const dir = path.dirname(composition.profileEntry);
  for (const name of ['client', 'client-primitives', 'http-mission']) {
    const withNodeOnly = good.resources.concat([{ path: path.join(dir, `${name}.js`) }]);
    assert.throws(() => assertBundleResources(composition, withNodeOnly), /bundle-forbidden:developer-node-only/, name);
  }
  const withoutProfile = good.resources.filter((r) => r.path !== composition.profileEntry);
  assert.throws(() => assertBundleResources(composition, withoutProfile), /bundle-missing:developer-profile/);
});
