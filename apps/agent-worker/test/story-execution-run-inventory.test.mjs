// D06 N02 offline proof: the shared Run inventory at the ACTUAL SDK start boundary and exact remote ownership.
// The real fixture composition wrappers and the real production native transport run over an injected fake SDK
// client. No database, Temporal, Kubernetes or network. Not native evidence; the live native journey is NOT RUN.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createFaultController } from './story-execution-fixture/faults.mjs';
import {
  composeFixture,
  createRunCustody,
} from './story-execution-fixture/composition.mjs';
import {
  createInvocationScope,
  wrapOwnerWithStartBoundary,
} from './story-execution-fixture/start-boundary.mjs';
import {
  createInventory,
  createTemporalClientAdapter,
} from './story-execution-qualification.mjs';

const NS_ID = '77777777-7777-4777-8777-777777777777';
const NS = 'offscreen-agent-poc-ns';
const OP = '11111111-1111-4111-8111-111111111111';
const MISSION = '22222222-2222-4222-8222-222222222222';
const CAP = 'a'.repeat(64);
const BUNDLE = 'c'.repeat(64);
const RUN = '33333333-3333-4333-8333-333333333333';
const RUN2 = '44444444-4444-4444-8444-444444444444';
const TYPE = 'storyExecutionFixtureV1';
const QUEUE = 'story-execution-fixture-e1-v1';
const WF = `story-execution-fixture-e1-${MISSION}`;
const TUPLE = ['story-execution.start.v1', OP, MISSION, CAP, BUNDLE];
const BYTES = Buffer.from(JSON.stringify(TUPLE), 'utf8');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const rid = (n) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;

const snapshot = (n = 1, over = {}) => ({
  scope: { operationId: OP, missionId: MISSION },
  captureSha: CAP,
  route: [NS_ID, NS, WF, TYPE, QUEUE, BUNDLE],
  start: { bytes: new Uint8Array(BYTES), sha256: sha(BYTES) },
  version: 1,
  count: n,
  reservationId: rid(n),
  reservedAtMs: 1,
  positiveSeen: false,
  candidateRunId: null,
  runId: null,
  phase: 'dispatching',
  ...over,
});

function mkJournal() {
  const log = [];
  let n = 0;
  const j = {
    log,
    failIntent: null,
    failOutcome: null,
    intent(kind, fields) {
      if (j.failIntent === kind) throw new Error('journal unavailable');
      log.push(['intent', kind, fields]);
      return (n += 1);
    },
    outcome(_seq, kind, fields) {
      if (j.failOutcome === kind) throw new Error('journal unavailable');
      log.push(['outcome', kind, fields]);
    },
  };
  return j;
}

/** Injected SDK boundary: only what the production transport and the adapter touch. */
function mkSdk(over = {}) {
  const sdk = {
    starts: [],
    terminates: [],
    cancels: [],
    startImpl: async () => ({ firstExecutionRunId: RUN }),
    // exact Run state by runId: { status, bytes, type, queue, first }
    runs: new Map(),
    latest: null, // candidate returned by a workflowId-only describe
    describeFails: false,
    ...over,
  };
  const firstEvent = (runId) => {
    const r = sdk.runs.get(runId);
    if (r === undefined) return null;
    return {
      eventId: 1,
      eventType: 1,
      workflowExecutionStartedEventAttributes: {
        workflowType: { name: r.type ?? TYPE },
        taskQueue: { name: r.queue ?? QUEUE },
        firstExecutionRunId: r.first ?? runId,
        originalExecutionRunId: r.first ?? runId,
        input: {
          payloads: [
            {
              metadata: { encoding: Buffer.from('json/plain') },
              data: r.bytes ?? BYTES,
            },
          ],
        },
      },
    };
  };
  sdk.client = {
    connection: {
      withAbortSignal: (_s, fn) => fn(),
      withDeadline: (_d, fn) => fn(),
    },
    workflow: {
      start: async (type, options) => {
        sdk.starts.push({ type, options });
        return sdk.startImpl(type, options);
      },
      getHandle: (workflowId, runId) => ({
        describe: async () => {
          if (sdk.describeFails) throw new Error('unavailable');
          const id = runId ?? sdk.latest;
          const r = id === null ? undefined : sdk.runs.get(id);
          if (r === undefined) {
            const e = new Error('not found');
            e.name = 'WorkflowNotFoundError';
            throw e;
          }
          return {
            workflowId,
            runId: id,
            type: r.type ?? TYPE,
            status: { name: r.status },
          };
        },
        terminate: async () => {
          sdk.terminates.push(runId);
          sdk.runs.get(runId).status = 'TERMINATED';
        },
        cancel: async () => {
          sdk.cancels.push(runId);
        },
      }),
    },
    workflowService: {
      getWorkflowExecutionHistory: async ({ execution }) => ({
        history: { events: [firstEvent(execution.runId)].filter(Boolean) },
      }),
      describeNamespace: async () => ({ namespaceInfo: { id: NS_ID } }),
    },
  };
  sdk.owner = {
    connection: {},
    connect: async () => sdk.client,
    close: async () => {},
  };
  return sdk;
}

async function compose({
  sdk = mkSdk(),
  journal = mkJournal(),
  over = {},
} = {}) {
  const c = createFaultController({
    journal,
    scenarioId: 's1',
    deadlineMs: Date.now() + 60_000,
    suite: 'recovery',
  });
  const controller = over.controller ?? c;
  let adapter = null;
  const lazy = {
    start: (a) => adapter.start(a),
    describe: (w, r, ms) => adapter.describe(w, r, ms),
    discover: (e) => adapter.discover(e),
    terminate: (w, r) => adapter.terminate(w, r),
    cancel: (w, r) => adapter.cancel(w, r),
  };
  const comp = await composeFixture({
    admission: { manifest: { suite: 'recovery' } },
    db: { transaction: async () => undefined },
    namespaceAdmission: { id: NS_ID, name: NS, owner: sdk.owner, host: null },
    bundleReceipt: { bundleSha256: BUNDLE },
    journal,
    controller,
    scenarioId: 's1',
    runDeps: {
      normalBundle: {},
      hostApi: {
        startNormalGeneration: async () => ({ stop: async () => {} }),
      },
      verifyProof: () => {},
      startProofWorker: async () => ({ stop: async () => {} }),
      client: lazy,
      canTerminate: true,
      ...(over.runDeps ?? {}),
    },
  });
  adapter = createTemporalClientAdapter({
    client: sdk.client,
    namespace: NS,
    namespaceId: NS_ID,
    inventory: comp.inventory,
  });
  return { sdk, journal, comp, adapter };
}

const safeText = (journal) => JSON.stringify(journal.log);

test('relay intent is durable BEFORE the SDK start; the Run is visible in the same inventory as direct starts; no raw bytes are journaled', async () => {
  const f = await compose();
  let atSdk = null;
  f.sdk.startImpl = async () => {
    atSdk = f.journal.log.map((l) => `${l[0]}.${l[1]}`);
    return { firstExecutionRunId: RUN };
  };
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  const obs = await f.comp.transport.submit(snapshot(1), 5000);
  assert.equal(obs.evidence.kind, 'positive');
  assert.deepEqual(atSdk, ['intent.start']); // intent journaled, outcome not yet
  assert.equal(f.sdk.starts.length, 1);
  const [relay] = f.comp.inventory.entries;
  assert.equal(relay.outcome, 'accepted');
  assert.equal(relay.runId, RUN);
  assert.deepEqual(
    Object.keys(relay.desc).sort(),
    [
      'bundleSha',
      'kind',
      'namespaceId',
      'operationId',
      'queue',
      'reservationId',
      'scenarioId',
      'startSha',
      'type',
      'workflowId',
    ].sort(),
  );
  assert.equal(relay.desc.kind, 'relay');
  assert.equal(relay.desc.startSha, sha(BYTES));
  assert.equal(Buffer.compare(relay.startBytes, BYTES), 0); // detached private copy
  assert.notEqual(relay.startBytes.buffer, snapshot().start.bytes.buffer);
  assert.ok(!safeText(f.journal).includes('story-execution.start.v1')); // never the raw bytes

  // a direct start lands in the SAME inventory
  f.sdk.startImpl = async () => ({ firstExecutionRunId: RUN2 });
  await f.comp.startDirectTestRun({
    snapshot: { ...snapshot(0), count: 0, reservationId: null },
  });
  assert.deepEqual(
    f.comp.inventory.entries.map((e) => e.desc.kind),
    ['relay', 'direct'],
  );
  assert.equal(f.comp.inventory, f.comp.inventory);
});

test('a failed journal intent produces zero SDK starts (relay and direct)', async () => {
  const f = await compose();
  f.journal.failIntent = 'start';
  const obs = await f.comp.transport.submit(snapshot(1), 5000);
  assert.equal(obs.evidence.kind, 'unavailable');
  assert.equal(f.sdk.starts.length, 0);
  assert.equal(f.comp.inventory.entries.length, 0);
  await assert.rejects(
    f.comp.startDirectTestRun({
      snapshot: { ...snapshot(0), count: 0, reservationId: null },
    }),
    /journal/,
  );
  assert.equal(f.sdk.starts.length, 0);
});

test('the actual accepted Run is retained even when the lost-ACK fault suppresses the positive response', async () => {
  const journal = mkJournal();
  const base = createFaultController({
    journal,
    scenarioId: 's1',
    deadlineMs: Date.now() + 60_000,
    suite: 'recovery',
  });
  const controller = {
    ...base,
    afterAcceptedStart: async (_s, o) => ({
      snapshot: o.snapshot,
      kind: 'start',
      evidence: { kind: 'unavailable' },
    }),
  };
  const f = await compose({ journal, over: { controller } });
  const obs = await f.comp.transport.submit(snapshot(1), 5000);
  assert.equal(obs.evidence.kind, 'unavailable'); // suppressed
  assert.equal(f.comp.inventory.entries[0].outcome, 'accepted');
  assert.equal(f.comp.inventory.entries[0].runId, RUN);
});

test('SDK rejection and unknown submission are never classified as proven absence; duplicates are distinguished', async () => {
  const f = await compose();
  f.sdk.startImpl = async () => {
    throw new Error('connection reset after send');
  };
  const a = await f.comp.transport.submit(snapshot(1), 5000);
  assert.equal(a.evidence.kind, 'unavailable'); // transport cannot prove no-send
  assert.equal(f.comp.inventory.entries[0].outcome, 'unknown'); // inventory never says not-sent
  f.sdk.startImpl = async () => {
    const e = new Error('exists');
    e.name = 'WorkflowExecutionAlreadyStartedError';
    throw e;
  };
  await f.comp.transport.submit(snapshot(2), 5000);
  assert.equal(f.comp.inventory.entries[1].outcome, 'duplicate');
  // an unavailable connection never reaches the SDK start: no entry, and nothing was sent
  const g = await compose();
  g.sdk.owner.connect = async () => {
    throw new Error('down');
  };
  const obs = await g.comp.transport.submit(snapshot(1), 5000);
  assert.equal(obs.evidence.kind, 'unavailable');
  assert.equal(g.sdk.starts.length, 0);
  assert.equal(g.comp.inventory.entries.length, 0);
});

test('repeated reservation attempts for one Workflow ID keep every attempt as separate evidence', async () => {
  const f = await compose();
  f.sdk.startImpl = async () => {
    throw new Error('lost');
  };
  await f.comp.transport.submit(snapshot(1), 5000);
  f.sdk.startImpl = async () => ({ firstExecutionRunId: RUN });
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  await f.comp.transport.submit(snapshot(2), 5000);
  const es = f.comp.inventory.entriesFor(WF);
  assert.equal(es.length, 2);
  assert.deepEqual(
    es.map((e) => [e.desc.reservationId, e.outcome, e.runId]),
    [
      [rid(1), 'unknown', null],
      [rid(2), 'accepted', RUN],
    ],
  );
});

test('the start boundary refuses a missing scope, a latched suite, a failed admission recheck and any actual start that differs from the snapshot', async () => {
  const sdk = mkSdk();
  const journal = mkJournal();
  const inventory = createInventory(journal);
  const scope = createInvocationScope();
  const gate = { latched: false };
  let admitted = true;
  const owner = wrapOwnerWithStartBoundary({
    owner: sdk.owner,
    inventory,
    scope,
    isOpen: () => !gate.latched,
    recheck: () => {
      if (!admitted) throw new Error('admission lost');
    },
    scenarioId: () => 's1',
    namespace: { id: NS_ID, name: NS },
  });
  const client = await owner.connect();
  const opts = (over = {}) => ({
    workflowId: WF,
    taskQueue: QUEUE,
    args: [TUPLE],
    ...over,
  });
  await assert.rejects(client.workflow.start(TYPE, opts()), /no trusted/);
  const inScope = (fn) => scope.run(snapshot(1), fn);
  for (const [type, o] of [
    [TYPE, opts({ workflowId: 'other' })],
    [TYPE, opts({ taskQueue: 'other' })],
    ['other', opts()],
    [TYPE, opts({ args: [TUPLE, 1] })],
    [TYPE, opts({ args: [[...TUPLE.slice(0, 4), 'd'.repeat(64)]] })],
  ])
    await assert.rejects(
      inScope(() => client.workflow.start(type, o)),
      /does not match/,
    );
  admitted = false;
  await assert.rejects(
    inScope(() => client.workflow.start(TYPE, opts())),
    /admission lost/,
  );
  admitted = true;
  gate.latched = true;
  await assert.rejects(
    inScope(() => client.workflow.start(TYPE, opts())),
    /latched/,
  );
  gate.latched = false;
  assert.equal(sdk.starts.length, 0);
  assert.equal(inventory.entries.length, 0);
  await inScope(() => client.workflow.start(TYPE, opts()));
  assert.equal(sdk.starts.length, 1);
});

test('an outcome-journal failure after submission keeps the in-memory Run and latches all further work', async () => {
  const f = await compose();
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  f.journal.failOutcome = 'start';
  await f.comp.transport.submit(snapshot(1), 5000);
  const [e] = f.comp.inventory.entries;
  assert.equal(e.runId, RUN);
  assert.equal(e.outcome, 'accepted');
  assert.equal(f.comp.inventory.latched, true);
  const before = f.sdk.starts.length;
  const obs = await f.comp.transport.submit(snapshot(2), 5000);
  assert.equal(obs.evidence.kind, 'unavailable');
  assert.equal(f.sdk.starts.length, before);
  await assert.rejects(
    f.comp.startDirectTestRun({
      snapshot: { ...snapshot(0), count: 0, reservationId: null },
    }),
    /latched/,
  );
});

test('a matching unknown Run is discovered, independently verified and terminated exactly once', async () => {
  const f = await compose();
  f.sdk.startImpl = async () => {
    throw new Error('lost response');
  };
  await f.comp.transport.submit(snapshot(1), 5000);
  f.sdk.runs.set(RUN, { status: 'RUNNING' }); // it actually exists
  f.sdk.latest = RUN;
  const res = await f.comp.shutdown();
  assert.equal(f.comp.inventory.entries[0].runId, RUN);
  assert.deepEqual(f.sdk.terminates, [RUN]);
  assert.equal(res.settled, true);
});

test('not-found, unavailable, foreign bytes, wrong type, successor and mismatched Runs stay unresolved and are never touched', async () => {
  const cases = {
    'not found': (sdk) => {
      sdk.latest = null;
    },
    unavailable: (sdk) => {
      sdk.describeFails = true;
    },
    'foreign bytes': (sdk) => {
      sdk.runs.set(RUN, { status: 'RUNNING', bytes: Buffer.from('[9]') });
      sdk.latest = RUN;
    },
    'wrong queue': (sdk) => {
      sdk.runs.set(RUN, { status: 'RUNNING', queue: 'other' });
      sdk.latest = RUN;
    },
    'continued as new': (sdk) => {
      sdk.runs.set(RUN, { status: 'CONTINUED_AS_NEW' });
      sdk.latest = RUN;
    },
    'successor chain': (sdk) => {
      sdk.runs.set(RUN, { status: 'RUNNING', first: RUN2 });
      sdk.latest = RUN;
    },
  };
  for (const [name, arrange] of Object.entries(cases)) {
    const f = await compose();
    f.sdk.startImpl = async () => {
      throw new Error('lost');
    };
    await f.comp.transport.submit(snapshot(1), 5000);
    arrange(f.sdk);
    const res = await f.comp.shutdown();
    assert.equal(res.settled, false, name);
    assert.equal(f.comp.inventory.entries[0].runId, null, name);
    assert.deepEqual([f.sdk.terminates, f.sdk.cancels], [[], []], name);
    assert.ok(
      res.unresolved.some((u) => u.why === 'no-known-run'),
      name,
    );
  }
});

test('caller-supplied history evidence cannot mint ownership', async () => {
  const f = await compose();
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  const supplied = { descriptor: { workflowId: WF }, startBytes: BYTES };
  await assert.rejects(f.adapter.history(WF, RUN, supplied), /not owned/);
  assert.deepEqual(await f.adapter.describe(WF, RUN), {
    verified: false,
    status: 'unknown',
  });
  await assert.rejects(
    f.comp.interruptOwnedRun(WF, RUN, 'terminate'),
    /not owned/,
  );
  assert.deepEqual([f.sdk.terminates, f.sdk.cancels], [[], []]);
});

test('an exact verified owned Run can be interrupted; an unverified one receives zero cancel/terminate calls', async () => {
  const f = await compose();
  f.sdk.startImpl = async () => ({ firstExecutionRunId: RUN });
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  const direct = await f.comp.startDirectTestRun({
    snapshot: { ...snapshot(0), count: 0, reservationId: null },
  });
  assert.equal(direct.runId, RUN);
  assert.equal(
    await f.comp.interruptOwnedRun(WF, RUN, 'terminate'),
    'terminated',
  );
  assert.deepEqual(f.sdk.terminates, [RUN]);

  const g = await compose();
  g.sdk.startImpl = async () => ({ firstExecutionRunId: RUN });
  g.sdk.runs.set(RUN, { status: 'RUNNING', bytes: Buffer.from('[9]') }); // does not match the original bytes
  await g.comp.startDirectTestRun({
    snapshot: { ...snapshot(0), count: 0, reservationId: null },
  });
  await assert.rejects(
    g.comp.interruptOwnedRun(WF, RUN, 'cancel'),
    /not verified/,
  );
  await assert.rejects(
    g.comp.interruptOwnedRun(WF, RUN, 'terminate'),
    /not verified/,
  );
  const res = await g.comp.shutdown();
  assert.deepEqual([g.sdk.terminates, g.sdk.cancels], [[], []]);
  assert.equal(res.settled, false);
});

test('cleanup terminates one physical Run once even when several attempts reference it', async () => {
  const f = await compose();
  f.sdk.startImpl = async () => ({ firstExecutionRunId: RUN });
  f.sdk.runs.set(RUN, { status: 'RUNNING' });
  await f.comp.transport.submit(snapshot(1), 5000); // accepted
  f.sdk.startImpl = async () => {
    const e = new Error('exists');
    e.name = 'WorkflowExecutionAlreadyStartedError';
    throw e;
  };
  f.sdk.latest = RUN;
  await f.comp.transport.submit(snapshot(2), 5000); // duplicate of the same physical Run
  assert.equal(f.comp.inventory.entriesFor(WF).length, 2);
  const res = await f.comp.shutdown();
  assert.deepEqual(f.sdk.terminates, [RUN]); // exactly once
  assert.equal(res.settled, true);
  assert.equal(f.comp.inventory.entries[1].runId, RUN); // second attempt keeps its own evidence, adopted
});

test('N01 settlement guarantees are preserved through the shared inventory (latched composition refuses new starts)', async () => {
  const f = await compose();
  await f.comp.shutdown();
  const obs = await f.comp.transport.submit(snapshot(1), 5000);
  assert.equal(obs.evidence.kind, 'unavailable');
  assert.equal(f.sdk.starts.length, 0);
  await assert.rejects(
    f.comp.startDirectTestRun({
      snapshot: { ...snapshot(0), count: 0, reservationId: null },
    }),
    /latched/,
  );
  assert.equal(typeof createRunCustody, 'function');
});
