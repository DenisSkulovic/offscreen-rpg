import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { EXPECTED_PINS, verifyBundle, verifyNamespace } from '../dist/admission.js';
import { ENV, parseConfig, TASK_QUEUE, TEMPORAL_ADDRESS } from '../dist/config.js';
import { Refusal, classify, createDiagnostics, createModelObserver, createSdkLogger } from '../dist/diagnostics.js';

const CANARY = 'CANARY-sk-live-7f3a "}{\n$(rm -rf /)';
const NS_ID = '0b3c1f6a-5d2e-4f7a-9c11-2e8d4b6a7c90';
const HASH = 'a'.repeat(64);
const base = {
  [ENV.profile]: 'synthetic-e1',
  [ENV.namespace]: 'offscreen-dev-3',
  [ENV.namespaceId]: NS_ID,
  [ENV.address]: TEMPORAL_ADDRESS,
  [ENV.queue]: TASK_QUEUE,
  [ENV.podUid]: '1d2c3b4a-0000-4000-8000-123456789abc',
  [ENV.podName]: 'agent-worker-7d9f-abcde',
  [ENV.bundleSha256]: HASH,
};

function refusal(env) {
  try {
    parseConfig(env);
  } catch (error) {
    assert.ok(error instanceof Refusal);
    return error;
  }
  assert.fail('config accepted');
}

test('exact config parses and is frozen', () => {
  const config = parseConfig(base);
  assert.equal(config.namespace, 'offscreen-dev-3');
  assert.equal(config.queue, 'agent-worker-e1-v1');
  assert.ok(Object.isFrozen(config));
});

test('bad profile, endpoint, namespace, ids, queue and hash are refused without echoing values', () => {
  const cases = [
    [ENV.profile, 'other'],
    [ENV.address, '127.0.0.1:7233'],
    [ENV.address, 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7234'],
    [ENV.queue, 'default'],
    [ENV.namespace, 'default'],
    [ENV.namespace, 'offscreen-dev-0'],
    [ENV.namespace, 'offscreen-dev-03'],
    [ENV.namespaceId, 'not-a-uuid'],
    [ENV.podUid, NS_ID.toUpperCase()],
    [ENV.podName, 'Bad_Name'],
    [ENV.bundleSha256, 'g'.repeat(64)],
    [ENV.bundleSha256, 'a'.repeat(63)],
  ];
  for (const [key, value] of cases) {
    const error = refusal({ ...base, [key]: value });
    assert.match(error.code, /^config-/);
    assert.equal(error.message, error.code);
  }
  const canary = refusal({ ...base, [ENV.namespace]: CANARY });
  assert.ok(!canary.message.includes('CANARY'));
});

test('missing, unexpected OFFSCREEN_AGENT and credential environment are refused', () => {
  for (const key of Object.keys(base)) {
    const env = { ...base };
    delete env[key];
    assert.equal(refusal(env).code, 'config-missing');
  }
  assert.equal(refusal({ ...base, OFFSCREEN_AGENT_EXTRA: '1' }).code, 'config-unexpected-key');
  assert.equal(refusal({ ...base, offscreen_agent_x: '1' }).code, 'config-unexpected-key');
  for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_FOO', 'MY_SECRET', 'DB_PASSWORD', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'GITHUB_TOKEN']) {
    const error = refusal({ ...base, [key]: CANARY });
    assert.equal(error.code, 'config-credential-refused');
    assert.ok(!error.message.includes(key));
  }
});

function probeClient(response, { never = false, reject } = {}) {
  const calls = [];
  return {
    calls,
    connection: {
      withDeadline: (deadline, fn) => {
        calls.push({ deadline });
        return fn();
      },
      workflowService: {
        describeNamespace: (request) => {
          calls.push(request);
          if (never) return new Promise(() => {});
          if (reject) return Promise.reject(reject);
          return Promise.resolve(response);
        },
      },
    },
  };
}
const registered = { namespaceInfo: { name: 'offscreen-dev-3', id: NS_ID, state: 1 } };
const idOnly = { namespace: 'offscreen-dev-3', namespaceId: NS_ID };

test('namespace admission requires exact name, id and registered state', async () => {
  const ok = probeClient(registered);
  await verifyNamespace(ok, idOnly);
  assert.deepEqual(ok.calls.at(-1), { namespace: 'offscreen-dev-3' });
  await verifyNamespace(probeClient({ namespaceInfo: { ...registered.namespaceInfo, state: 'NAMESPACE_STATE_REGISTERED' } }), idOnly);
  const bad = [
    { namespaceInfo: { ...registered.namespaceInfo, name: 'offscreen-dev-4' } },
    { namespaceInfo: { ...registered.namespaceInfo, id: '9b3c1f6a-5d2e-4f7a-9c11-2e8d4b6a7c90' } },
    { namespaceInfo: { ...registered.namespaceInfo, state: 2 } },
    { namespaceInfo: { ...registered.namespaceInfo, state: 0 } },
    { namespaceInfo: { ...registered.namespaceInfo, state: undefined } },
    {},
    null,
  ];
  for (const response of bad) {
    await assert.rejects(verifyNamespace(probeClient(response), idOnly), (e) => e instanceof Refusal && /^namespace-/.test(e.code));
  }
});

test('namespace probe failure is classified without raw text and never-settling probe hits the deadline', async () => {
  await assert.rejects(verifyNamespace(probeClient(null, { reject: new Error(CANARY) }), idOnly), (e) => {
    assert.equal(e.code, 'namespace-unreadable');
    assert.ok(!e.message.includes('CANARY'));
    return true;
  });
  const started = Date.now();
  await assert.rejects(verifyNamespace(probeClient(null, { never: true }), idOnly, 25), (e) => e.code === 'namespace-deadline');
  assert.ok(Date.now() - started < 2000);
});

const bundleBytes = Buffer.from('// compiled workflow bundle');
const bundleHash = createHash('sha256').update(bundleBytes).digest('hex');
function files(receiptPatch = {}, bytes = bundleBytes) {
  const receipt = { format: 1, bundleSha256: bundleHash, bundleBytes: bytes.length, pins: { ...EXPECTED_PINS }, ...receiptPatch };
  return {
    readFile: async (file) => {
      if (file.endsWith('workflow-bundle.js')) return bytes;
      if (file.endsWith('bundle-receipt.json')) return Buffer.from(JSON.stringify(receipt));
      throw new Error('ENOENT');
    },
  };
}

test('bundle admission binds bytes, receipt, pin and configured hash', async () => {
  const admitted = await verifyBundle({ bundleSha256: bundleHash }, '/dist', files());
  assert.equal(admitted.codePath, '/dist/workflow-bundle.js');
  const refused = async (config, f) =>
    assert.rejects(verifyBundle(config, '/dist', f), (e) => e instanceof Refusal && /^bundle-/.test(e.code));
  await refused({ bundleSha256: HASH }, files());
  await refused({ bundleSha256: bundleHash }, files({ bundleSha256: HASH }));
  await refused({ bundleSha256: bundleHash }, files({ bundleBytes: 1 }));
  await refused({ bundleSha256: bundleHash }, files({ pins: { ...EXPECTED_PINS, ai: '7.0.184' } }));
  await refused({ bundleSha256: bundleHash }, files({ format: 2 }));
  await refused({ bundleSha256: bundleHash }, files({ pins: null }));
  await refused({ bundleSha256: bundleHash }, { readFile: async () => { throw new Error('ENOENT'); } });
  // corrupted bytes with a stale receipt
  await refused({ bundleSha256: bundleHash }, files({}, Buffer.from('// tampered')));
});

test('diagnostics keep only allowlisted bounded fields; malicious canary never appears', () => {
  const lines = [];
  const diag = createDiagnostics({ write: (l) => lines.push(l), clock: () => 123456789012345678901n });
  diag.emit('failed', { code: CANARY, state: CANARY, level: CANARY, workflowId: CANARY, runId: 'x'.repeat(500), activityId: '7', attempt: 1e9 });
  diag.emit(CANARY, { code: classify(new Error(CANARY)), extra: CANARY });
  const logger = createSdkLogger(diag);
  logger.log('ERROR', CANARY, { secret: CANARY, nested: { a: CANARY } });
  logger.warn(CANARY, { k: CANARY });
  logger.info(CANARY);
  logger.debug(CANARY);
  logger.trace(CANARY);
  createModelObserver(diag)({ phase: 'failed', workflowId: 'wf-1', runId: CANARY, activityId: '3', attempt: 1 });
  const out = lines.join('');
  assert.ok(!out.includes('CANARY'), out);
  assert.ok(!out.includes('rm -rf'));
  for (const line of lines) {
    const parsed = JSON.parse(line);
    assert.match(parsed.generation, /^[0-9a-f-]{36}$/);
    assert.equal(parsed.ts, '123456789012345678901');
    assert.deepEqual(Object.keys(parsed).filter((k) => !['event', 'generation', 'ts', 'code', 'state', 'level', 'workflowId', 'runId', 'activityId', 'attempt'].includes(k)), []);
  }
  assert.equal(lines.length, 5);
  assert.equal(JSON.parse(lines[4]).event, 'model.failed');
  assert.equal(classify(new Error(CANARY)), 'unclassified');
  assert.equal(classify(Object.assign(new Error('x'), { name: 'GracefulShutdownPeriodExpiredError' })), 'force-deadline-expired');
});
