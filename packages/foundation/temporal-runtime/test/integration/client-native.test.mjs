// Offline native-client fixture (API-E1-08 T01).
//
// Real installed @temporalio/client 1.24 Connection/Client, real @grpc/grpc-js
// (resolved through the client package, no new dependency) against a disposable
// grpc-js Server on 127.0.0.1:0 that speaks the pinned WorkflowService method
// paths with pinned protobuf encoding. It is a fake gRPC service, not Temporal.
// No external network, no cluster, no provider.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClientConnection, namespaceRefusal } from '../../dist/client.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..', '..', '..');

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
const WORKFLOW_TYPE = 'storytellerDeveloperMissionV1';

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

// ---- compiled modules: 04 adapter and 05 scope ----------------------------
const ADAPTER_DIR = join(REPO, 'packages/platform/storyteller-developer/dist');
const SCOPE_JS = join(REPO, 'apps/api/dist/src/foundation/http/rpc-scope.js');
const { createImmediateMissionClient } = await import(pathToFileURL(join(ADAPTER_DIR, 'http-mission.js')).href);
const { createMission } = await import(pathToFileURL(join(ADAPTER_DIR, 'profile.js')).href);
const scopeAvailable = existsSync(SCOPE_JS);
const { createRpcScope } = scopeAvailable ? await import(pathToFileURL(SCOPE_JS).href) : {};
const NO_SCOPE = scopeAvailable ? false : 'compiled apps/api/dist foundation rpc-scope.js absent (build the API foundation first)';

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

// ---- scope helpers ---------------------------------------------------------
function makePermit(kind = 'read') {
  const state = { stuck: 0, tracked: 0 };
  return {
    state,
    kind,
    released: false,
    track(p) {
      state.tracked += 1;
      p.then(
        () => {},
        () => {},
      );
      return p;
    },
    settleWith() {},
    reportStuck() {
      state.stuck += 1;
    },
  };
}

function recordingTimers() {
  const sets = [];
  return {
    sets,
    set: (fn, ms) => {
      sets.push(ms);
      return setTimeout(fn, ms);
    },
    clear: (h) => clearTimeout(h),
  };
}

/** Result-style 05 scope adapted to the 04 throw-style scope, as the controller does. */
function domainScope(scope) {
  return {
    async rpc(fn) {
      const result = await scope.rpc(fn);
      if (result.ok) return result.value;
      if (result.kind === 'native-error') throw result.error;
      throw Object.assign(new Error('scope-refusal'), { dispatched: result.dispatched });
    },
  };
}

function fakeClock(start = 0) {
  const clock = { t: start, now: () => clock.t };
  return clock;
}

function adapterFor(client) {
  return createImmediateMissionClient({
    client,
    namespace: NAMESPACE,
    namespaceId: NAMESPACE_ID,
    queue: QUEUE,
    namespaceRefusal,
    onNamespaceMismatch: () => {
      throw new Error('unexpected namespace mismatch');
    },
  });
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
  const mission = createMission(missionId, 'x');
  const payload = defaultPayloadConverter.toPayload(mission);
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
    const workflowId = `agent-core-e1-${missionId}`;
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
          args: [createMission(missionId, 'x')],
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
  test('dedicated options: one injected UNAVAILABLE yields exactly one start and start-uncertain', { timeout: 20000, skip: NO_SCOPE }, async () => {
    const missionId = randomUUID();
    await withFixture(
      { StartWorkflowExecution: (c) => c.fail(grpc.status.UNAVAILABLE) },
      async ({ server, client, connection }) => {
        console.log(JSON.stringify({ effectiveOptions: { interceptors: connection.options.interceptors?.length, channelArgs: connection.options.channelArgs } }));
        assert.deepEqual(connection.options.interceptors, []);
        assert.equal(connection.options.channelArgs['grpc.enable_retries'], 0);
        const scope = createRpcScope({ permit: makePermit('submit'), connection });
        try {
          const reply = await adapterFor(client).submit(domainScope(scope), { missionId, input: 'x' });
          assert.deepEqual(reply, { ok: false, code: 'start-uncertain' });
        } finally {
          scope.dispose();
        }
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

  test('success acknowledges the exact first Run through the real adapter', { timeout: 20000, skip: NO_SCOPE }, async () => {
    const missionId = randomUUID();
    const runId = randomUUID();
    await withFixture(
      { StartWorkflowExecution: (c) => c.reply({ runId }) },
      async ({ server, client, connection }) => {
        const scope = createRpcScope({ permit: makePermit('submit'), connection });
        try {
          const reply = await adapterFor(client).submit(domainScope(scope), { missionId, input: 'x' });
          assert.deepEqual(reply, { ok: true, status: 'accepted', missionId, workflowId: `agent-core-e1-${missionId}`, runId });
        } finally {
          scope.dispose();
        }
        assert.equal(server.count('StartWorkflowExecution'), 1);
      },
    );
  });
});

describe('1 MiB receive cap', () => {
  const missionId = randomUUID();
  const runId = randomUUID();
  const workflowId = `agent-core-e1-${missionId}`;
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

  test('adapter get maps an oversize history to observation-unavailable', { timeout: 20000, skip: NO_SCOPE }, async () => {
    await withFixture(
      {
        DescribeWorkflowExecution: (c) =>
          c.reply(describeResponse({ workflowId: c.request.execution.workflowId, runId: c.request.execution.runId, status: RUNNING })),
        GetWorkflowExecutionHistory: (c) => c.replyRaw(historyOfSize(missionId, CAP + 1)),
      },
      async ({ client, connection }) => {
        const scope = createRpcScope({ permit: makePermit('read'), connection });
        try {
          const reply = await adapterFor(client).get(domainScope(scope), { missionId, runId });
          assert.deepEqual(reply, { ok: false, code: 'observation-unavailable' });
        } finally {
          scope.dispose();
        }
      },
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

describe('05 RpcScope against the real connection', () => {
  const opts = { skip: NO_SCOPE, timeout: 20000 };

  async function deadlineCase(remaining, expectedBudget) {
    await withFixture({}, async ({ server, client, connection }) => {
      const clock = fakeClock(0);
      const timers = recordingTimers();
      const scope = createRpcScope({
        permit: makePermit('read'),
        connection,
        monotonicNow: clock.now,
        timers,
      });
      try {
        clock.t = 12000 - remaining;
        const wallBefore = Date.now();
        const result = await scope.rpc(() => client.workflowService.describeNamespace({ namespace: NAMESPACE }));
        assert.equal(result.ok, true);
        const wallAfter = Date.now();
        const record = server.calls.filter((c) => c.method === 'DescribeNamespace').at(-1);
        const delta = deadlineMs(record.deadline) - (wallBefore + expectedBudget);
        console.log(JSON.stringify({ remaining, expectedBudget, nativeDeadlineAllowanceMs: delta }));
        assert.ok(delta >= -5, `deadline never below budget: ${delta}`);
        assert.ok(deadlineMs(record.deadline) <= wallAfter + expectedBudget + 250, `deadline within 250ms allowance: ${delta}`);
        assert.ok(deadlineMs(record.deadline) - wallBefore < remaining + 250 || remaining > expectedBudget);
        // local timers: operation budget first, then the per-RPC timer equal to the native budget
        assert.equal(timers.sets[0], 12000);
        assert.equal(timers.sets[1], expectedBudget);
      } finally {
        scope.dispose();
      }
    });
  }

  test('9000 ms remaining: native deadline is the 5000 ms cap, never 9000', opts, async () => {
    await deadlineCase(9000, 5000);
  });

  test('1800 ms remaining: native deadline and local timer are 1800 ms', opts, async () => {
    await deadlineCase(1800, 1800);
  });

  test('expired operation makes zero native calls (scope and adapter)', opts, async () => {
    await withFixture({ StartWorkflowExecution: (c) => c.fail(grpc.status.UNAVAILABLE) }, async ({ server, client, connection }) => {
      const clock = fakeClock(0);
      const scope = createRpcScope({ permit: makePermit('submit'), connection, monotonicNow: clock.now });
      try {
        clock.t = 12000;
        const before = server.calls.length;
        const result = await scope.rpc(() => client.workflowService.describeNamespace({ namespace: NAMESPACE }));
        assert.deepEqual(result, { ok: false, kind: 'refused', reason: 'budget-exhausted', dispatched: false, stuck: false });
        const reply = await adapterFor(client).submit(domainScope(scope), { missionId: randomUUID(), input: 'x' });
        assert.deepEqual(reply, { ok: false, code: 'not-ready' });
        assert.equal(server.calls.length, before);
        assert.equal(server.count('StartWorkflowExecution'), 0);
      } finally {
        scope.dispose();
      }
    });
  });

  test('scope abort in flight cancels server-side, settles within grace; parallel scope unaffected', opts, async () => {
    let releaseOther;
    await withFixture(
      {
        DescribeWorkflowExecution: (c) => {
          if (c.request.execution.workflowId === 'held') return;
          releaseOther = () => c.reply(describeResponse({ workflowId: 'other', runId: c.request.execution.runId, status: RUNNING }));
        },
      },
      async ({ server, client, connection }) => {
        const runId = randomUUID();
        const permit = makePermit('read');
        const shutdown = new AbortController();
        const scope = createRpcScope({ permit, connection, shutdownSignal: shutdown.signal });
        const other = createRpcScope({ permit: makePermit('read'), connection });
        try {
          const otherPending = other.rpc(() =>
            client.workflowService.describeWorkflowExecution({ namespace: NAMESPACE, execution: { workflowId: 'other', runId } }),
          );
          const pendingHeld = scope.rpc(() =>
            client.workflowService.describeWorkflowExecution({ namespace: NAMESPACE, execution: { workflowId: 'held', runId } }),
          );
          await eventually(() => server.calls.some((c) => c.request?.execution?.workflowId === 'held'), 'held dispatched');
          shutdown.abort();
          const result = await pendingHeld;
          assert.deepEqual(result, { ok: false, kind: 'refused', reason: 'shutdown', dispatched: true, stuck: false });
          assert.equal(permit.state.stuck, 0);
          await eventually(() => server.calls.find((c) => c.request?.execution?.workflowId === 'held').cancelled, 'server-side cancellation');
          assert.equal(server.calls.find((c) => c.request?.execution?.workflowId === 'other').cancelled, false);
          releaseOther();
          const done = await otherPending;
          assert.equal(done.ok, true);
        } finally {
          scope.dispose();
          other.dispose();
        }
      },
    );
  });

  test('dispatched submit is not cancelled by a request disconnect', opts, async () => {
    let release;
    await withFixture(
      { StartWorkflowExecution: (c) => (release = () => c.reply({ runId: randomUUID() })) && undefined },
      async ({ server, client, connection }) => {
        const disconnect = new AbortController();
        const scope = createRpcScope({ permit: makePermit('submit'), connection, disconnectSignal: disconnect.signal });
        try {
          const pending = scope.rpc(() => client.workflow.start(WORKFLOW_TYPE, { workflowId: 'w-d', taskQueue: QUEUE, args: [] }), {
            dispatches: true,
          });
          await eventually(() => server.count('StartWorkflowExecution') === 1, 'start dispatched');
          disconnect.abort();
          await sleep(200);
          assert.equal(server.calls.at(-1).cancelled, false);
          release();
          const result = await pending;
          assert.equal(result.ok, true);
        } finally {
          scope.dispose();
        }
      },
    );
  });
});

describe('native DescribeWorkflowExecutionResponse projection through the real SDK and 04 adapter', () => {
  const missionId = randomUUID();
  const runId = randomUUID();
  const workflowId = `agent-core-e1-${missionId}`;

  function handlers(describeOverride) {
    return {
      DescribeWorkflowExecution: (c) =>
        c.reply(describeResponse({ workflowId, runId, status: RUNNING, ...describeOverride })),
      GetWorkflowExecutionHistory: (c) => historyReply(c, missionId),
    };
  }

  async function get(describeOverride) {
    let reply;
    await withFixture(handlers(describeOverride), async ({ client, connection }) => {
      const scope = createRpcScope({ permit: makePermit('read'), connection });
      try {
        reply = await adapterFor(client).get(domainScope(scope), { missionId, runId });
      } finally {
        scope.dispose();
      }
    });
    return reply;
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

  test('running', { timeout: 20000, skip: NO_SCOPE }, async () => {
    assert.deepEqual(await get({}), { ok: true, status: 'running', missionId, workflowId, runId });
  });

  test('terminal (failed close event)', { timeout: 20000, skip: NO_SCOPE }, async () => {
    assert.deepEqual(await get({ status: FAILED }), {
      ok: true,
      status: 'failed',
      code: 'workflow-failed',
      missionId,
      workflowId,
      runId,
    });
  });

  test('mismatch: wrong task queue, run or type refuses as execution-mismatch', { timeout: 20000, skip: NO_SCOPE }, async () => {
    const mismatch = { ok: false, code: 'execution-mismatch' };
    assert.deepEqual(await get({ taskQueue: 'other-queue' }), mismatch);
    assert.deepEqual(await get({ runId: randomUUID() }), mismatch);
    assert.deepEqual(await get({ type: 'otherWorkflow' }), mismatch);
  });
});
