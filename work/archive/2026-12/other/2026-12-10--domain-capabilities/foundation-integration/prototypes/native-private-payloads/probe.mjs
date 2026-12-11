// FND-D01 design-only native storage discriminator. Executed ONLY by run.sh in isolation.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@temporalio/client';
import {
  DefaultLogger,
  NativeConnection,
  Runtime,
  Worker,
} from '@temporalio/worker';
import {
  assertDurableIsolation,
  startEphemeralTemporal,
} from '../durable/fixture-server.ts';

// common/proto are transitive dependencies of the pinned SDK, not new runtime dependencies.
const require = createRequire(import.meta.url);
const workerRequire = createRequire(require.resolve('@temporalio/worker'));
const commonRequire = createRequire(
  workerRequire.resolve('@temporalio/common'),
);
const {
  ApplicationFailure,
  DefaultFailureConverter,
  defaultPayloadConverter,
  ExternalStorage,
  StorageDriverClaim,
} = workerRequire('@temporalio/common');
const { isReferencePayload, decodeReferencePayload } = workerRequire(
  '@temporalio/common/lib/internal-non-workflow',
);
const { temporal } = commonRequire('@temporalio/proto');
const Payload = temporal.api.common.v1.Payload;
const cli = assertDurableIsolation();
for (const name of [
  '@temporalio/activity',
  '@temporalio/client',
  '@temporalio/testing',
  '@temporalio/worker',
  '@temporalio/workflow',
]) {
  assert.equal(
    require(`${name}/package.json`).version,
    '1.24.0',
    'SDK pin mismatch',
  );
}
assert.equal(
  workerRequire('@temporalio/common/package.json').version,
  '1.24.0',
);
assert.equal(commonRequire('@temporalio/proto/package.json').version, '1.24.0');
const { LocalObjectStorage } = await import(
  pathToFileURL(path.join(import.meta.dirname, 'obj/testing.js')).href
);
const scratch = await mkdtemp(path.join(import.meta.dirname, 'fnd-data-'));
const objectStorage = new LocalObjectStorage(scratch);
const marker = `FND_PRIVATE_${randomUUID()}_`;
const small = `${marker}small`;
const large = `${marker}large:${'界\u0001😀'.repeat(24000)}`;
const sealedPrefix = `${marker}SEALED:`;
const maxBytes = 2 * 1024 * 1024; // proof ceiling only
const sha = (bytes) => createHash('sha256').update(bytes).digest();
const contains = (bytes, text) =>
  Buffer.from(bytes ?? []).includes(Buffer.from(text));
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
let armed = false,
  faultCount = 0,
  edits = 0,
  readbacks = 0,
  generations = 0;
let stores = 0,
  retrieves = 0;

// Test-only adapter for existing local immutable object storage. Native Protobuf bytes, opaque
// random claims, bounded reads, integrity verification. No assertion of production IAM/retention.
const driver = {
  name: 'fnd-probe-local',
  type: 'fnd-probe-local',
  async store(context, payloads) {
    const claims = [];
    for (const payload of payloads) {
      if (armed && contains(payload.data, sealedPrefix)) {
        armed = false;
        faultCount++;
        throw new Error('PROBE_STORE_UNAVAILABLE');
      }
      const bytes = Buffer.from(Payload.encode(payload).finish());
      if (bytes.length > maxBytes - 32) throw new Error('PROBE_TOO_LARGE');
      const id = randomUUID();
      const saved = await objectStorage.putIfAbsent(
        `payload/${id}`,
        Buffer.concat([sha(bytes), bytes]),
        'application/octet-stream',
        context.abortSignal,
      );
      if (saved !== 'written') throw new Error('PROBE_CLAIM_COLLISION');
      stores++;
      claims.push(new StorageDriverClaim({ id }));
    }
    return claims;
  },
  async retrieve(context, claims) {
    const values = [];
    for (const claim of claims) {
      const { id } = claim.claimData;
      if (Object.keys(claim.claimData).length !== 1 || !idPattern.test(id))
        throw new Error('PROBE_INVALID_CLAIM');
      const stored = Buffer.from(
        await objectStorage.get(`payload/${id}`, maxBytes, context.abortSignal),
      );
      const bytes = stored.subarray(32);
      if (stored.length < 32 || !stored.subarray(0, 32).equals(sha(bytes)))
        throw new Error('PROBE_CORRUPT');
      values.push(Payload.decode(bytes));
      retrieves++;
    }
    return values;
  },
};
const dataConverter = {
  externalStorage: new ExternalStorage({
    drivers: [driver],
    payloadSizeThreshold: 0,
  }),
};
const activities = {
  async generate(input) {
    generations++;
    return `generated:${input}`;
  },
  async readDocument(input) {
    return `document:${input}`;
  },
  async editDocument(key, input) {
    assert.match(key, idPattern);
    edits++;
    const body = `${sealedPrefix}${input}`;
    const saved = await objectStorage.putIfAbsent(
      `effect/${key}`,
      Buffer.from(body),
      'text/plain',
    );
    assert.equal(saved, 'written'); // repeated effect is a proof failure, not a supported retry
    armed = true; // fail first attempt to offload this exact already-sealed result
    return body;
  },
  async readSeal(key) {
    assert.match(key, idPattern);
    readbacks++;
    return Buffer.from(
      await objectStorage.get(`effect/${key}`, maxBytes),
    ).toString('utf8');
  },
  async finish(input) {
    return `final:${input}`;
  },
  async failSafely(input) {
    try {
      throw new Error(input, { cause: new Error(input) });
    } catch {
      throw ApplicationFailure.nonRetryable(
        'PROBE_SAFE_FAILURE',
        'ProbeFailure',
      );
    }
  },
};
// Check raw history and SDK log fields, including Uint8Array payloads (not JSON.stringify alone).
function assertNoMarker(value, seen = new WeakSet()) {
  if (typeof value === 'string') {
    assert.ok(
      !value.includes(marker),
      'private sentinel in persisted/log field',
    );
    return;
  }
  if (value instanceof Uint8Array) {
    assert.ok(!contains(value, marker), 'private sentinel in raw bytes');
    return;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    assertNoMarker(key, seen);
    assertNoMarker(value[key], seen);
  }
}
function assertRefs(payloads) {
  assert.ok(payloads?.length > 0, 'expected payload absent');
  for (const p of payloads) {
    assert.ok(isReferencePayload(p), 'expected external reference, not inline');
    const claim = decodeReferencePayload(p);
    assert.equal(claim.driverName, driver.name);
    assert.match(claim.claimData.id, idPattern);
  }
}
async function checkHistory(handle, completed, expectedCompletedActivities) {
  const history = await handle.fetchHistory();
  assertNoMarker(history);
  const events = history.events ?? [];
  assertRefs(
    events.find((e) => e.workflowExecutionStartedEventAttributes)
      .workflowExecutionStartedEventAttributes.input.payloads,
  );
  const scheduled = events.filter(
    (e) => e.activityTaskScheduledEventAttributes,
  );
  assert.ok(scheduled.length >= 1);
  for (const e of scheduled)
    assertRefs(e.activityTaskScheduledEventAttributes.input.payloads);
  const activityResults = events.filter(
    (e) => e.activityTaskCompletedEventAttributes,
  );
  assert.equal(activityResults.length, expectedCompletedActivities);
  for (const e of activityResults)
    assertRefs(e.activityTaskCompletedEventAttributes.result.payloads);
  if (completed)
    assertRefs(
      events.find((e) => e.workflowExecutionCompletedEventAttributes)
        .workflowExecutionCompletedEventAttributes.result.payloads,
    );
  else assert.ok(events.some((e) => e.workflowExecutionFailedEventAttributes));
  return events;
}

let server, connection;
const logs = [];
Runtime.install({
  logger: new DefaultLogger('WARN', (entry) => logs.push(entry)),
});
try {
  // Native converter's encodeCommonAttributes does NOT remove arbitrary failure type strings.
  const raw = new DefaultFailureConverter({
    encodeCommonAttributes: true,
  }).errorToFailure(
    ApplicationFailure.nonRetryable(small, small, small),
    defaultPayloadConverter,
  );
  assert.equal(raw.applicationFailureInfo.type, small);
  console.log(
    'PASS pinned failure-type negative control (native encoding alone is insufficient)',
  );
  server = await startEphemeralTemporal(cli);
  connection = await NativeConnection.connect({ address: server.address });
  const client = new Client({
    connection: server.env.connection,
    namespace: server.namespace,
    dataConverter,
  });
  const taskQueue = `fnd-${randomUUID()}`;
  const worker = await Worker.create({
    connection,
    namespace: server.namespace,
    taskQueue,
    workflowsPath: path.join(import.meta.dirname, 'flow.ts'),
    activities,
    dataConverter,
    maxConcurrentActivityTaskExecutions: 1,
    maxConcurrentWorkflowTaskExecutions: 2,
  });
  const start = (input, mode) =>
    client.workflow.start('fndProbe', {
      taskQueue,
      workflowId: randomUUID(),
      args: [input, randomUUID(), mode],
      workflowExecutionTimeout: '35 seconds',
    });
  await worker.runUntil(async () => {
    const direct = await start(small, 'direct');
    assert.equal(await direct.result(), `generated:${small}`);
    await checkHistory(direct, true, 1);
    console.log(
      'PASS small private payload, native reference-only history, exact roundtrip',
    );
    const multi = await start(large, 'multi');
    assert.ok(
      (await multi.result()) ===
        `final:${sealedPrefix}document:generated:${large}`,
      'multi-step result changed',
    );
    const events = await checkHistory(multi, true, 4); // generate, read, readback, finish
    assert.equal(faultCount, 1);
    assert.equal(edits, 1);
    assert.equal(readbacks, 1);
    assert.equal(generations, 2);
    assert.ok(
      events.some(
        (e) =>
          e.activityTaskFailedEventAttributes ||
          e.activityTaskTimedOutEventAttributes,
      ),
    );
    console.log(
      'PASS multi-step private payload + offload failure after synthetic seal + exact readback, no repeated edit',
    );
    const failed = await start(small, 'fail');
    await assert.rejects(failed.result());
    await checkHistory(failed, false, 0);
    console.log('PASS sanitized failure, no private sentinel in history');
  });
  assertNoMarker(logs);
  assert.ok(stores > 0 && retrieves > 0);
  console.log(
    `PASS SDK warning/error log scan; native stores=${stores} retrieves=${retrieves}`,
  );
  console.log(
    'FND05 TRANSPORT DISCRIMINATOR PASS (not H02 or integrated writer qualification)',
  );
} finally {
  try {
    await connection?.close();
  } finally {
    try {
      await server?.teardown();
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
