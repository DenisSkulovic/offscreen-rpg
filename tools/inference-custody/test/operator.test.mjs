import assert from 'node:assert/strict';
import {
  chmodSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createStoredClaimLookup } from '@offscreen/inference/operator-lookup';

const TOOL_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { main } = await import(path.join(TOOL_ROOT, 'dist/src/cli.js'));
const { verifyNativeTerminal } = await import(
  path.join(TOOL_ROOT, 'dist/src/native-evidence.js')
);

const GEN_ID = 'gen-test-receipt-01';
const MODEL = 'openai/gpt-4o-mini';
const PROVIDER = 'OpenAI';
const TARGET_PASSWORD = 'SECRET_PASSWORD';
const NAMESPACE_ID = '11111111-2222-4333-8444-555555555555';

function privateDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'if-e1-op-'));
  chmodSync(dir, 0o700);
  return dir;
}

function writePrivateFile(dir, name, content, mode = 0o600) {
  const filePath = path.join(dir, name);
  writeFileSync(filePath, content, { encoding: 'utf8', mode });
  chmodSync(filePath, mode);
  return filePath;
}

function routeFixture() {
  const vector = {
    requests: '1',
    input_tokens: '400',
    generated_tokens: '0',
    microusd: '500',
    background_jobs: '0',
  };
  return {
    routeId: 'fake:economy',
    routeRevision: 1,
    priceVersion: 'fixture.v1',
    routeHash: 'ab'.repeat(32),
    executionPolicyDigest: 'cd'.repeat(32),
    sourceDigest: '05a48763efdad0f56f43a62e65b811d1422f04788eff08a45b6e1333d5d357ae',
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    issuer: 'fixture-issuer',
    perAttempt: vector,
    recipeEnvelopes: {
      'direct.v1': { ...vector },
      'read-then-result.v1': { ...vector },
    },
    maxWireBytes: 64_000,
    validUntilMs: Date.now() + 600_000,
  };
}

function targetDocument(connectionHost = '127.0.0.1') {
  const database = 'offscreen_fixture';
  const role = 'if_e1_operator';
  const url = `postgresql://${role}:${TARGET_PASSWORD}@${connectionHost}:5432/${database}`;
  return JSON.stringify({
    schemaVersion: 1,
    operatorConnectionUrl: url,
    databaseOid: 16_384,
    runtimeRole: 'if_e1_runtime',
    grantIssuerId: 'fixture-issuer',
    namespaceName: 'fixture-ns',
    namespaceId: NAMESPACE_ID,
    route: routeFixture(),
  });
}

async function captureMain(argv, envPatch = {}, deps = undefined, events = []) {
  const envBackup = {};
  for (const key of Object.keys(envPatch)) {
    envBackup[key] = process.env[key];
    if (envPatch[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = envPatch[key];
    }
  }

  let stdout = '';
  const originalWrite = process.stdout.write;
  const originalExit = process.exit;
  process.exitCode = undefined;
  process.stdout.write = (chunk, _encoding, callback) => {
    stdout += String(chunk);
    events.push('stdout');
    if (typeof callback === 'function') {
      callback();
    }
    return true;
  };
  process.exit = () => {
    throw new Error('process.exit must not be called by command execution');
  };

  let exitCode;
  try {
    await main(argv, deps);
    exitCode = process.exitCode;
  } finally {
    process.stdout.write = originalWrite;
    process.exit = originalExit;
    process.exitCode = undefined;
    for (const key of Object.keys(envPatch)) {
      if (envBackup[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = envBackup[key];
      }
    }
  }

  return { stdout, exitCode };
}

function lookupJson(overrides = {}) {
  return JSON.stringify({
    id: GEN_ID,
    model: MODEL,
    provider: PROVIDER,
    native_tokens_prompt: 100,
    native_tokens_completion: 50,
    total_tokens: 150,
    total_cost: 0.001,
    ...overrides,
  });
}

function lookupRequest(partialOverrides = {}) {
  return {
    operationId: randomUUID(),
    attemptId: randomUUID(),
    issuer: 'openrouter:production',
    externalGenerationId: GEN_ID,
    expectedModel: MODEL,
    expectedProvider: PROVIDER,
    wireHash: 'aa'.repeat(32),
    partial: {
      issuer: 'openrouter:production',
      externalGenerationId: GEN_ID,
      reportedModel: MODEL,
      reportedProvider: PROVIDER,
      inputTokens: 100,
      generatedTokens: 50,
      totalTokens: 150,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: '0.001',
      chargedMicrousd: '1000',
      calculatedMicrousd: null,
      ...partialOverrides,
    },
  };
}

test('forbidden and malformed CLI commands refuse before target validation', async () => {
  for (const command of ['enable', 'unstick', 'reopen']) {
    const { stdout, exitCode } = await captureMain([command]);
    assert.equal(exitCode, 1);
    assert.equal(JSON.parse(stdout.trim()).code, 'invalid-cli');
  }

  const { stdout: unknownFlag } = await captureMain([
    'inspect',
    '--target',
    '/tmp/absent-target',
    '--bogus',
    'x',
    '--request',
    '/tmp/absent-request',
  ]);
  assert.equal(JSON.parse(unknownFlag.trim()).code, 'invalid-cli');
});

test('protected target admission rejects symlink, world-readable files, and ambient DATABASE_URL', async () => {
  const root = privateDir();
  try {
    const valid = writePrivateFile(root, 'target.json', targetDocument());
    const request = writePrivateFile(root, 'request.json', '{}');

    const symlinkPath = path.join(root, 'target-link.json');
    symlinkSync(valid, symlinkPath);
    chmodSync(symlinkPath, 0o600);

    const symlinkOut = await captureMain([
      'inspect',
      '--target',
      symlinkPath,
      '--request',
      request,
    ]);
    assert.equal(JSON.parse(symlinkOut.stdout.trim()).code, 'invalid-target');

    const loose = writePrivateFile(root, 'target-loose.json', targetDocument());
    chmodSync(loose, 0o644);
    const looseOut = await captureMain([
      'inspect',
      '--target',
      loose,
      '--request',
      request,
    ]);
    assert.equal(JSON.parse(looseOut.stdout.trim()).code, 'invalid-target');

    const ambient = await captureMain(
      ['inspect', '--target', valid, '--request', request],
      { DATABASE_URL: 'postgres://leak:secret@127.0.0.1:5432/leak' },
    );
    assert.equal(JSON.parse(ambient.stdout.trim()).code, 'invalid-target');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('reconcile-claimed rejects unknown request fields without leaking target password', async () => {
  const root = privateDir();
  try {
    const target = writePrivateFile(root, 'target.json', targetDocument());
    const request = writePrivateFile(
      root,
      'request.json',
      JSON.stringify({
        operationId: randomUUID(),
        attemptId: randomUUID(),
        externalGenerationId: GEN_ID,
      }),
    );
    const { stdout } = await captureMain([
      'reconcile-claimed',
      '--target',
      target,
      '--request',
      request,
    ]);
    assert.equal(JSON.parse(stdout.trim()).code, 'invalid-request');
    assert.equal(stdout.includes(TARGET_PASSWORD), false);
    const disk = readFileSync(target, 'utf8');
    assert.equal(stdout.includes(disk), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createStoredClaimLookup uses one bounded generation GET without credentials', async () => {
  const calls = [];
  const lookup = createStoredClaimLookup(async (request) => {
    calls.push(request.url);
    return { status: 200, text: lookupJson() };
  });
  const observation = await lookup(lookupRequest());
  assert.equal(observation.kind, 'known-invalid');
  assert.equal(calls.length, 1);
  const url = calls[0];
  assert.equal(
    url,
    `https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(GEN_ID)}`,
  );
  assert.equal(/key|token|authorization/i.test(url), false);

  const refuse = createStoredClaimLookup(async () => ({ status: 404, text: '' }));
  await assert.rejects(() => refuse(lookupRequest()), /lookup-refused/);
  const oversize = createStoredClaimLookup(async () => ({
    status: 200,
    text: 'x'.repeat(65_537),
  }));
  await assert.rejects(() => oversize(lookupRequest()), /lookup-refused/);
  // 30_000 three-byte characters: under 64Ki UTF-16 units but over 64KiB UTF-8.
  const multibyte = createStoredClaimLookup(async () => ({
    status: 200,
    text: '\u20ac'.repeat(30_000),
  }));
  await assert.rejects(() => multibyte(lookupRequest()), /lookup-refused/);
  const empty = createStoredClaimLookup(async () => ({ status: 200, text: '{}' }));
  await assert.rejects(() => empty(lookupRequest()), /lookup-refused/);

  let transportCalls = 0;
  const once = createStoredClaimLookup(async () => {
    transportCalls += 1;
    return { status: 404, text: '' };
  });
  await assert.rejects(() => once(lookupRequest()), /lookup-refused/);
  assert.equal(transportCalls, 1);
});

test('verifyNativeTerminal never opens a connection and respects namespace and status gates', async () => {
  assert.equal(await verifyNativeTerminal(null, sampleBinding()), null);
  assert.equal(await verifyNativeTerminal(undefined, sampleBinding()), null);

  const binding = sampleBinding();

  const wrongName = {
    workflowService: {
      describeNamespace: async () => ({
        namespaceInfo: { name: 'other', id: binding.namespaceId },
      }),
    },
    workflow: { getHandle: () => ({ describe: async () => ({}) }) },
  };
  assert.equal(await verifyNativeTerminal(wrongName, binding), null);

  const running = {
    workflowService: {
      describeNamespace: async () => ({
        namespaceInfo: { name: binding.namespaceName, id: binding.namespaceId },
      }),
    },
    workflow: {
      getHandle: () => ({
        describe: async () => ({
          workflowId: binding.workflowId,
          runId: binding.runNativeId,
          status: { name: 'RUNNING' },
        }),
      }),
    },
  };
  assert.equal(await verifyNativeTerminal(running, binding), null);

  let followRuns;
  const completed = {
    workflowService: {
      describeNamespace: async () => ({
        namespaceInfo: { name: binding.namespaceName, id: binding.namespaceId },
      }),
    },
    workflow: {
      getHandle: (_wf, _run, options) => {
        followRuns = options?.followRuns;
        return {
          describe: async () => ({
            workflowId: binding.workflowId,
            runId: binding.runNativeId,
            status: { name: 'COMPLETED' },
            closeTime: new Date('2030-01-01T00:00:00.000Z'),
          }),
        };
      },
    },
  };
  const evidence = await verifyNativeTerminal(completed, binding);
  assert.ok(evidence);
  assert.equal(evidence.native.workflowId, binding.workflowId);
  assert.equal(evidence.native.runNativeId, binding.runNativeId);
  assert.equal(followRuns, false);

  const throwing = {
    workflowService: {
      describeNamespace: async () => {
        throw new Error('boom');
      },
    },
    workflow: { getHandle: () => ({ describe: async () => ({}) }) },
  };
  assert.equal(await verifyNativeTerminal(throwing, binding), null);
});

function sampleBinding() {
  return {
    namespaceId: NAMESPACE_ID,
    namespaceName: 'fixture-ns',
    workflowId: 'wf-1',
    runNativeId: 'run-1',
    workflowType: 'typedInferenceMission',
    taskQueue: 'if-e1-typed-fixture',
  };
}

test('createStoredClaimLookup validates registered issuer and claimed identity before transport', async () => {
  let transportCalls = 0;
  const lookup = createStoredClaimLookup(async () => {
    transportCalls += 1;
    return { status: 200, text: lookupJson() };
  });
  const bad = [
    { ...lookupRequest(), issuer: 'other:issuer' },
    { ...lookupRequest(), externalGenerationId: '' },
    lookupRequest({ externalGenerationId: 'gen-other' }),
    lookupRequest({ issuer: 'other:issuer' }),
  ];
  for (const request of bad) {
    await assert.rejects(() => lookup(request), /lookup-refused/);
  }
  assert.equal(transportCalls, 0);
});

function fakeDatabase(events) {
  return {
    transaction: async () => {
      throw new Error('transaction must not run in composed command tests');
    },
    close: async () => {
      events.push('db-close');
    },
  };
}

function nativeClient({ runId, status = 'COMPLETED', events, namespaceHang = false }) {
  const binding = sampleBinding();
  return {
    client: {
      workflowService: {
        describeNamespace: namespaceHang
          ? () => new Promise(() => {})
          : async () => ({
              namespaceInfo: { name: binding.namespaceName, id: binding.namespaceId },
            }),
      },
      workflow: {
        getHandle: (workflowId, requestedRunId, options) => {
          assert.equal(requestedRunId, binding.runNativeId);
          assert.equal(options.followRuns, false);
          return {
            describe: async () => ({
              workflowId,
              runId: runId ?? requestedRunId,
              status: { name: status },
              closeTime: new Date('2030-01-01T00:00:00.000Z'),
            }),
          };
        },
      },
    },
    close: async () => {
      events.push('native-close');
    },
  };
}

/** Operator double that consumes authority the way the recovery closure port does. */
function recordingOperator(seen) {
  return (_database, authority, lookupClaimed) => {
    seen.lookupClaimed = lookupClaimed;
    return {
      closeAbandonedOperation: async (request) => {
        const terminal = await authority.verifyTerminal(request.native);
        seen.terminal = terminal;
        if (terminal === null && request.reason !== 'deadline') {
          return { kind: 'refused', code: 'not-terminal' };
        }
        return { kind: 'ok', value: { reason: terminal === null ? 'deadline' : 'terminal' } };
      },
    };
  };
}

function closeRequestJson(overrides = {}) {
  return JSON.stringify({
    operationId: randomUUID(),
    native: sampleBinding(),
    accountId: randomUUID(),
    runId: randomUUID(),
    expectedRevision: 1,
    reason: 'terminal',
    ...overrides,
  });
}

async function composedClose({ requestOverrides, native, hang = false }) {
  const root = privateDir();
  const events = [];
  const seen = {};
  try {
    const target = writePrivateFile(root, 'target.json', targetDocument());
    const request = writePrivateFile(
      root,
      'request.json',
      closeRequestJson(requestOverrides),
    );
    const result = await captureMain(
      ['close-abandoned', '--target', target, '--request', request],
      {},
      {
        createDatabase: () => fakeDatabase(events),
        createOperator: recordingOperator(seen),
        ...(native === undefined
          ? {}
          : { openNativeClient: async () => nativeClient({ ...native, events }) }),
      },
      events,
    );
    return { ...result, events, seen };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('composed close command: exact native terminal evidence reaches closure and resources close before output', async () => {
  const { stdout, exitCode, events, seen } = await composedClose({ native: {} });
  assert.equal(exitCode, 0);
  assert.equal(JSON.parse(stdout.trim()).kind, 'ok');
  assert.equal(seen.terminal.status, 'completed');
  assert.deepEqual(seen.terminal.native, sampleBinding());
  assert.deepEqual(events, ['db-close', 'native-close', 'stdout']);
  assert.throws(() => seen.lookupClaimed(), /lookup-disabled/);
});

test('composed close command: wrong Run or missing native evidence cannot authorize early close, resources still close', async () => {
  const wrongRun = await composedClose({ native: { runId: 'run-other' } });
  assert.equal(wrongRun.seen.terminal, null);
  assert.equal(wrongRun.exitCode, 1);
  assert.equal(JSON.parse(wrongRun.stdout.trim()).code, 'not-terminal');
  assert.deepEqual(wrongRun.events, ['db-close', 'native-close', 'stdout']);

  const running = await composedClose({ native: { status: 'RUNNING' } });
  assert.equal(running.seen.terminal, null);
  assert.equal(JSON.parse(running.stdout.trim()).code, 'not-terminal');

  const noNative = await composedClose({});
  assert.equal(noNative.seen.terminal, null);
  assert.equal(noNative.exitCode, 1);
  assert.equal(JSON.parse(noNative.stdout.trim()).code, 'not-terminal');
  assert.deepEqual(noNative.events, ['db-close', 'stdout']);

  // Deadline closure takes the DB deadline path and never needs native proof.
  const deadline = await composedClose({ requestOverrides: { reason: 'deadline' } });
  assert.equal(deadline.exitCode, 0);
  assert.equal(deadline.seen.terminal, null);
});

test('composed command closes the database when the operator throws', async () => {
  const root = privateDir();
  const events = [];
  try {
    const target = writePrivateFile(root, 'target.json', targetDocument());
    const request = writePrivateFile(root, 'request.json', closeRequestJson());
    const { stdout, exitCode } = await captureMain(
      ['close-abandoned', '--target', target, '--request', request],
      {},
      {
        createDatabase: () => fakeDatabase(events),
        createOperator: () => ({
          closeAbandonedOperation: async () => {
            throw new Error('boom');
          },
        }),
      },
      events,
    );
    assert.equal(exitCode, 1);
    assert.equal(JSON.parse(stdout.trim()).code, 'command-failed');
    assert.deepEqual(events, ['db-close', 'stdout']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('native namespace description is bounded by the 5-second RPC contract', async () => {
  const events = [];
  const started = Date.now();
  const evidence = await verifyNativeTerminal(
    nativeClient({ events, namespaceHang: true }).client,
    sampleBinding(),
  );
  assert.equal(evidence, null);
  assert.ok(Date.now() - started < 7_000);
});
