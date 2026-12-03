// Offline native-client fixture (API-E1-08 T01).
//
// Real installed @temporalio/client 1.24 Connection/Client, real @grpc/grpc-js
// (resolved through the client package, no new dependency) against a disposable
// grpc-js Server on 127.0.0.1:0 that speaks the pinned WorkflowService method
// paths with pinned protobuf encoding. It is a fake gRPC service, not Temporal.
// No external network, no cluster, no provider.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createClientConnection } from '../../dist/client.js';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---- resolution: anchored at the resolved @temporalio/client package -------
const fromRuntime = createRequire(join(HERE, '..', '..', 'package.json'));
const clientPkgPath = realpathSync(fromRuntime.resolve('@temporalio/client/package.json'));
const fromClient = createRequire(clientPkgPath);
const grpc = fromClient('@grpc/grpc-js');
const grpcVersion = fromClient('@grpc/grpc-js/package.json').version;
const proto = fromClient('@temporalio/proto');
const { defaultPayloadConverter } = fromClient('@temporalio/common');
const clientVersion = JSON.parse(readFileSync(clientPkgPath, 'utf8')).version;

const WS = proto.temporal.api.workflowservice.v1.WorkflowService;
const v1 = proto.temporal.api.workflowservice.v1;
const enums = proto.temporal.api.enums.v1;
const SERVICE = WS.fullName.replace(/^\./, ''); // temporal.api.workflowservice.v1.WorkflowService

const CAP = 1048576;
const DEDICATED = Object.freeze({
  interceptors: [],
  channelArgs: { 'grpc.enable_retries': 0, 'grpc.max_receive_message_length': CAP },
});
const NAMESPACE = 'ns-offline';
const NAMESPACE_ID = 'ns-offline-id';
const QUEUE = 'q-offline';
const WORKFLOW_TYPE = 'clientNativeFixtureV1';
const workflowIdFor = (id) => `client-native-fixture-${id}`;

function fixturePayload(id) {
  return { id, input: 'fixture' };
}

console.log(
  JSON.stringify({
    fixture: 'client-native',
    temporalClient: clientVersion,
    temporalProto: fromClient('@temporalio/proto/package.json').version,
    grpcJs: grpcVersion,
    grpcResolvedFrom: realpathSync(fromClient.resolve('@grpc/grpc-js')),
    dedicatedOptions: DEDICATED,
  }),
);

// ---- fake WorkflowService --------------------------------------------------
function typeOf(name) {
  const t = v1[name];
  assert.ok(t, `pinned proto type ${name}`);
  return t;
}

function serviceDefinition() {
  const def = {};
  for (const [name, method] of Object.entries(WS.methods)) {
    def[name] = {
      path: `/${SERVICE}/${name}`,
      requestStream: false,
      responseStream: false,
      requestSerialize: (b) => b,
      requestDeserialize: (b) => b,
      responseSerialize: (b) => b,
      responseDeserialize: (b) => b,
      _req: method.requestType,
    };
  }
  return def;
}

const WIRE_METHODS = [
  'GetSystemInfo',
  'DescribeNamespace',
  'StartWorkflowExecution',
  'DescribeWorkflowExecution',
  'GetWorkflowExecutionHistory',
];

/**
 * handlers: { MethodName(ctx) } where ctx = { request, call, record, reply(obj), fail(code), hold() }.
 * Returning without reply/fail leaves the call held. Unlisted methods are UNIMPLEMENTED.
 */
async function startServer(handlers) {
  const calls = [];
  const server = new grpc.Server();
  const impl = {};
  const def = {};
  for (const name of WIRE_METHODS) {
    const full = serviceDefinition()[name];
    assert.ok(full, `pinned service has ${name}`);
    def[name] = full;
    const reqType = typeOf(full._req);
    const resType = typeOf(WS.methods[name].responseType);
    impl[name] = (call, callback) => {
      const record = { method: name, path: call.getPath(), deadline: call.getDeadline(), cancelled: false, request: undefined };
      calls.push(record);
      call.on('cancelled', () => {
        record.cancelled = true;
      });
      const request = reqType.decode(call.request);
      record.request = request;
      const ctx = {
        request,
        call,
        record,
        reply: (obj) => callback(null, Buffer.from(resType.encode(resType.create(obj)).finish())),
        replyRaw: (buf) => callback(null, buf),
        fail: (code) => callback({ code, details: 'injected' }),
      };
      const handler = handlers[name];
      if (!handler) return callback({ code: grpc.status.UNIMPLEMENTED, details: 'no handler' });
      handler(ctx, calls);
    };
  }
  server.addService(def, impl);
  const port = await new Promise((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, p) => (err ? reject(err) : resolve(p))),
  );
  return {
    calls,
    port,
    address: `127.0.0.1:${port}`,
    count: (m) => calls.filter((c) => c.method === m).length,
    close: () => server.forceShutdown(),
  };
}

const deadlineMs = (d) => (d instanceof Date ? d.getTime() : Number(d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function eventually(fn, what, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(10);
  }
  assert.fail(`timed out waiting for ${what}`);
}

const baseHandlers = () => ({
  GetSystemInfo: (c) => c.reply({ serverVersion: 'fixture' }),
  DescribeNamespace: (c) =>
    c.reply({ namespaceInfo: { name: NAMESPACE, id: NAMESPACE_ID, state: enums.NamespaceState.NAMESPACE_STATE_REGISTERED } }),
});

/** Bounded fixture: server + owner + client, always closed. */
async function withFixture(handlers, fn, { options = DEDICATED, namespace = NAMESPACE } = {}) {
  const server = await startServer({ ...baseHandlers(), ...handlers });
  const owner = createClientConnection({ address: server.address, namespace, connectTimeout: 3000, ...options });
  try {
    const client = await owner.connect();
    return await fn({ server, owner, client, connection: owner.connection });
  } finally {
    try {
      await Promise.race([owner.close(), sleep(3000)]);
    } finally {
      server.close();
    }
  }
}

// ---- native history/describe encoders -------------------------------------
function describeResponse({ workflowId, runId, taskQueue = QUEUE, type = WORKFLOW_TYPE, status }) {
  return {
    workflowExecutionInfo: {
      execution: { workflowId, runId },
      type: { name: type },
      taskQueue,
      status,
      startTime: { seconds: 1700000000, nanos: 0 },
      historyLength: 1,
    },
  };
}

function startedEvent(missionId, padding = 0) {
  const payload = defaultPayloadConverter.toPayload(fixturePayload(missionId));
  const payloads = [payload];
  if (padding > 0) payloads.push({ metadata: {}, data: new Uint8Array(padding) });
  return {
    eventId: 1,
    eventType: enums.EventType.EVENT_TYPE_WORKFLOW_EXECUTION_STARTED,
    workflowExecutionStartedEventAttributes: {
      workflowType: { name: WORKFLOW_TYPE },
      taskQueue: { name: QUEUE },
      input: { payloads },
    },
  };
}

function encodedHistory(missionId, padding = 0) {
  const t = typeOf('GetWorkflowExecutionHistoryResponse');
  return Buffer.from(t.encode(t.create({ history: { events: [startedEvent(missionId, padding)] } })).finish());
}

/** Valid history response whose encoded protobuf size is exactly `size` bytes. */
function historyOfSize(missionId, size) {
  let pad = Math.max(0, size - encodedHistory(missionId, 0).length - 8);
  for (let i = 0; i < 16; i += 1) {
    const buf = encodedHistory(missionId, pad);
    if (buf.length === size) return buf;
    pad += size - buf.length;
  }
  throw new Error(`cannot encode history of exactly ${size} bytes`);
}

function historyReply(c, missionId, { closeAs } = {}) {
  const { request } = c;
  if (request.historyEventFilterType === enums.HistoryEventFilterType.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT) {
    return c.reply({
      history: {
        events: [
          {
            eventId: 9,
            eventType: enums.EventType.EVENT_TYPE_WORKFLOW_EXECUTION_FAILED,
            workflowExecutionFailedEventAttributes: { failure: { message: 'x' } },
          },
        ],
      },
    });
  }
  void closeAs;
  return c.reply({ history: { events: [startedEvent(missionId)] } });
}

const RUNNING = enums.WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_RUNNING;
const FAILED = enums.WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_FAILED;

// ---------------------------------------------------------------------------
describe('native WorkflowService wire (pinned definition)', () => {
  test('five RPCs use pinned method paths and protobuf encoding through the real SDK', { timeout: 20000 }, async () => {
    assert.equal(clientVersion, '1.24.0');
    assert.match(grpcVersion, /^1\.\d+\.\d+$/);
    for (const name of WIRE_METHODS) assert.ok(WS.methods[name], `pinned definition has ${name}`);
    const missionId = randomUUID();
    const runId = randomUUID();
    const workflowId = workflowIdFor(missionId);
    await withFixture(
      {
        StartWorkflowExecution: (c) => c.reply({ runId }),
        DescribeWorkflowExecution: (c) =>
          c.reply(describeResponse({ workflowId: c.request.execution.workflowId, runId: c.request.execution.runId, status: RUNNING })),
        GetWorkflowExecutionHistory: (c) => historyReply(c, missionId),
      },
      async ({ server, client }) => {
        const ns = await client.workflowService.describeNamespace({ namespace: NAMESPACE });
        assert.equal(ns.namespaceInfo.name, NAMESPACE);
        const handle = await client.workflow.start(WORKFLOW_TYPE, {
          workflowId,
          taskQueue: QUEUE,
          args: [fixturePayload(missionId)],
          retry: { maximumAttempts: 1 },
        });
        assert.equal(handle.firstExecutionRunId, runId);
        const described = await client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
        assert.equal(described.runId, runId);
        const history = await client.workflowService.getWorkflowExecutionHistory({
          namespace: NAMESPACE,
          execution: { workflowId, runId },
          maximumPageSize: 1,
          waitNewEvent: false,
          skipArchival: true,
          historyEventFilterType: enums.HistoryEventFilterType.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT,
        });
        assert.equal(history.history.events.length, 1);

        const paths = new Set(server.calls.map((c) => c.path));
        for (const name of WIRE_METHODS) assert.ok(paths.has(`/${SERVICE}/${name}`), `wire path for ${name}`);
        const start = server.calls.find((c) => c.method === 'StartWorkflowExecution').request;
        assert.equal(start.namespace, NAMESPACE);
        assert.equal(start.workflowId, workflowId);
        assert.equal(start.taskQueue.name, QUEUE);
        assert.equal(start.workflowType.name, WORKFLOW_TYPE);
        assert.equal(start.retryPolicy.maximumAttempts, 1);
        const hist = server.calls.find((c) => c.method === 'GetWorkflowExecutionHistory').request;
        assert.equal(hist.maximumPageSize, 1);
        assert.equal(hist.waitNewEvent, false);
        assert.equal(hist.skipArchival, true);
        assert.equal(hist.nextPageToken.length, 0);
      },
    );
  });
});

describe('StartWorkflowExecution retry behavior', () => {
  test('dedicated options: one injected UNAVAILABLE yields one gRPC error and exactly one start RPC', { timeout: 20000 }, async () => {
    const missionId = randomUUID();
    const workflowId = workflowIdFor(missionId);
    await withFixture(
      { StartWorkflowExecution: (c) => c.fail(grpc.status.UNAVAILABLE) },
      async ({ server, client, connection }) => {
        assert.deepEqual(connection.options.interceptors, []);
        assert.equal(connection.options.channelArgs['grpc.enable_retries'], 0);
        await assert.rejects(
          client.workflowService.startWorkflowExecution({
            namespace: NAMESPACE,
            workflowId,
            workflowType: { name: WORKFLOW_TYPE },
            taskQueue: { name: QUEUE },
            input: { payloads: [defaultPayloadConverter.toPayload(fixturePayload(missionId))] },
          }),
          (error) => error.code === grpc.status.UNAVAILABLE,
        );
        await sleep(400); // a hidden retry would arrive within the SDK default backoff
        assert.equal(server.count('StartWorkflowExecution'), 1);
      },
    );
  });

  test('control: default SDK interceptors retry UNAVAILABLE (the counter discriminates)', { timeout: 20000 }, async () => {
    const runId = randomUUID();
    let n = 0;
    await withFixture(
      {
        StartWorkflowExecution: (c) => {
          n += 1;
          if (n === 1) return c.fail(grpc.status.UNAVAILABLE);
          return c.reply({ runId });
        },
      },
      async ({ server, client }) => {
        const handle = await client.workflow.start(WORKFLOW_TYPE, { workflowId: 'w-control', taskQueue: QUEUE, args: [] });
        assert.equal(handle.firstExecutionRunId, runId);
        assert.equal(server.count('StartWorkflowExecution'), 2);
      },
      { options: {} },
    );
  });
});

describe('1 MiB receive cap', () => {
  const missionId = randomUUID();
  const runId = randomUUID();
  const workflowId = workflowIdFor(missionId);
  const request = {
    namespace: NAMESPACE,
    execution: { workflowId, runId },
    maximumPageSize: 1,
    waitNewEvent: false,
    skipArchival: true,
    historyEventFilterType: enums.HistoryEventFilterType.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT,
  };

  test('1 MiB + 1 response is rejected; exactly 1 MiB and a small valid response succeed', { timeout: 20000 }, async () => {
    let size = CAP + 1;
    await withFixture(
      { GetWorkflowExecutionHistory: (c) => c.replyRaw(size === 0 ? encodedHistory(missionId) : historyOfSize(missionId, size)) },
      async ({ client }) => {
        await assert.rejects(client.workflowService.getWorkflowExecutionHistory(request), (e) => e.code === grpc.status.RESOURCE_EXHAUSTED);
        size = CAP;
        const atCap = await client.workflowService.getWorkflowExecutionHistory(request);
        assert.equal(atCap.history.events.length, 1);
        size = 0;
        const small = await client.workflowService.getWorkflowExecutionHistory(request);
        assert.equal(small.history.events.length, 1);
      },
    );
  });

  test('control: default (128 MiB) options accept the same 1 MiB + 1 response', { timeout: 20000 }, async () => {
    await withFixture(
      { GetWorkflowExecutionHistory: (c) => c.replyRaw(historyOfSize(missionId, CAP + 1)) },
      async ({ client }) => {
        const res = await client.workflowService.getWorkflowExecutionHistory(request);
        assert.equal(res.history.events.length, 1);
      },
      { options: { interceptors: [] } },
    );
  });

});

describe('native cancellation and deadline', () => {
  const held = (c) => {
    // leave unanswered
    void c;
  };
  const req = { namespace: NAMESPACE, execution: { workflowId: 'w', runId: randomUUID() } };

  test('scoped AbortSignal cancels the held RPC server-side; a parallel scope is unaffected', { timeout: 20000 }, async () => {
    let releaseOther;
    await withFixture(
      {
        DescribeWorkflowExecution: (c) => {
          if (c.request.execution.workflowId === 'held') return held(c);
          releaseOther = () => c.reply(describeResponse({ workflowId: 'other', runId: c.request.execution.runId, status: RUNNING }));
        },
      },
      async ({ server, client, connection }) => {
        const a = new AbortController();
        const b = new AbortController();
        const first = connection.withAbortSignal(a.signal, () =>
          client.workflowService.describeWorkflowExecution({ ...req, execution: { workflowId: 'held', runId: req.execution.runId } }),
        );
        const second = connection.withAbortSignal(b.signal, () =>
          client.workflowService.describeWorkflowExecution({ ...req, execution: { workflowId: 'other', runId: req.execution.runId } }),
        );
        const firstOutcome = first.then(
          () => 'resolved',
          (e) => e,
        );
        await eventually(() => server.count('DescribeWorkflowExecution') === 2, 'both calls dispatched');
        a.abort();
        const err = await firstOutcome;
        assert.equal(err.code, grpc.status.CANCELLED);
        await eventually(() => server.calls.find((c) => c.request?.execution?.workflowId === 'held').cancelled, 'server-side cancellation');
        const other = server.calls.find((c) => c.request?.execution?.workflowId === 'other');
        assert.equal(other.cancelled, false);
        releaseOther();
        const res = await second;
        assert.equal(res.workflowExecutionInfo.execution.workflowId, 'other');
      },
    );
  });

  test('native deadline: DEADLINE_EXCEEDED client-side with the server seeing the deadline and cancellation', { timeout: 20000 }, async () => {
    await withFixture({ DescribeWorkflowExecution: held }, async ({ server, client, connection }) => {
      const before = Date.now();
      await assert.rejects(
        connection.withDeadline(before + 300, () => client.workflowService.describeWorkflowExecution(req)),
        (e) => e.code === grpc.status.DEADLINE_EXCEEDED,
      );
      await eventually(() => server.calls[server.calls.length - 1].cancelled, 'server-side cancellation');
      const delta = deadlineMs(server.calls.at(-1).deadline) - (before + 300);
      console.log(JSON.stringify({ nativeDeadlineDeltaMs: delta }));
      assert.ok(delta >= -5 && delta <= 250, `deadline delta ${delta}`);
    });
  });
});

describe('native DescribeWorkflowExecutionResponse projection through the real SDK', () => {
  const missionId = randomUUID();
  const runId = randomUUID();
  const workflowId = workflowIdFor(missionId);

  function handlers(describeOverride) {
    return {
      DescribeWorkflowExecution: (c) =>
        c.reply(describeResponse({ workflowId, runId, status: RUNNING, ...describeOverride })),
      GetWorkflowExecutionHistory: (c) => historyReply(c, missionId),
    };
  }

  test('SDK describe projects identity, type, task queue and enum status', { timeout: 20000 }, async () => {
    await withFixture(handlers({ status: FAILED }), async ({ client }) => {
      const d = await client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
      assert.equal(d.workflowId, workflowId);
      assert.equal(d.runId, runId);
      assert.equal(d.type, WORKFLOW_TYPE);
      assert.equal(d.taskQueue, QUEUE);
      assert.deepEqual({ code: d.status.code, name: d.status.name }, { code: FAILED, name: 'FAILED' });
    });
    await withFixture(handlers({}), async ({ client }) => {
      const d = await client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
      assert.deepEqual({ code: d.status.code, name: d.status.name }, { code: RUNNING, name: 'RUNNING' });
    });
  });
});
