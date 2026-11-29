// Offline design specimen; run via stdin from packages/ai/agent-core.
// No server connection, dependency install, provider spend, or tracked output.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { bundleWorkflowCode } from '@temporalio/worker';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';
import { createFixturePlugin } from './test/fixtures/model.mjs';

const req = createRequire(resolve('package.json'));
function installedVersion(name) {
  let dir = dirname(req.resolve(name));
  for (;;) {
    const file = join(dir, 'package.json');
    if (existsSync(file)) {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (data.name === name) return data.version;
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`package manifest not found: ${name}`);
    dir = parent;
  }
}
const pins = {
  '@temporalio/worker': '1.24.0',
  '@temporalio/vercel-ai-sdk': '2.0.0',
  '@temporalio/workflow': '1.24.0',
  '@ai-sdk/provider': '4.0.39',
  ai: '7.0.183',
};
const receipt = { status: 'failed', stage: 'preflight', versions: {} };
let temp;
try {
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).name, '@offscreen/agent-core', 'run from Agent Core package');
  assert.ok(existsSync('dist/workflow.js'), 'existing Core build required');
  for (const [name, expected] of Object.entries(pins)) {
    receipt.versions[name] = installedVersion(name);
    assert.equal(receipt.versions[name], expected, `unexpected pin: ${name}`);
  }
  const observations = [];
  const fixture = createFixturePlugin(observations);
  const plugin = new AiSdkPlugin({ modelProvider: fixture.modelProvider, download: fixture.download });
  assert.equal(typeof plugin.configureBundler, 'function');
  assert.equal(typeof plugin.configureWorker, 'function');
  assert.equal(typeof plugin.configureReplayWorker, 'function');
  const configure = plugin.configureBundler.bind(plugin);
  let hooks = 0;
  plugin.configureBundler = (options) => { hooks++; return configure(options); };
  receipt.stage = 'bundle';
  const bundle = await bundleWorkflowCode({ workflowsPath: resolve('test/mission.workflow.ts'), plugins: [plugin] });
  assert.equal(hooks, 1, 'expected one actual bundler hook invocation');
  assert.ok(typeof bundle.code === 'string' && bundle.code.length > 0, 'empty bundle');
  temp = mkdtempSync(join(tmpdir(), 'offscreen-worker-bundle-'));
  const codePath = join(temp, 'workflow.js');
  writeFileSync(codePath, bundle.code, { mode: 0o600 });
  const bytes = readFileSync(codePath);
  receipt.bundleBytes = bytes.length;
  receipt.bundleSha256 = createHash('sha256').update(bytes).digest('hex');
  receipt.hookInvocations = hooks;
  receipt.stage = 'prebuilt-options';
  const workflowBundle = { codePath };
  const worker = await plugin.configureWorker({ taskQueue: 'offline-specimen', workflowBundle, plugins: [plugin] });
  const replay = await plugin.configureReplayWorker({ workflowBundle, plugins: [plugin] });
  for (const options of [worker, replay]) {
    assert.equal(options.workflowBundle?.codePath, codePath, 'bundle path was replaced');
    assert.equal(options.workflowsPath, undefined, 'unexpected runtime bundling path');
  }
  receipt.activities = Object.keys(worker.activities ?? {}).sort();
  assert.equal(typeof worker.activities?.invokeModel, 'function', 'missing model Activity');
  assert.equal(observations.length, 0, 'unexpected physical effect');
  receipt.status = 'pass';
  receipt.stage = 'offline-only';
} catch (error) {
  receipt.errorName = error?.name ?? 'Error';
  receipt.error = String(error?.message ?? 'unknown').slice(0, 1200);
  process.exitCode = 1;
} finally {
  if (temp) rmSync(temp, { recursive: true, force: true });
  console.log(JSON.stringify(receipt, null, 2));
}
