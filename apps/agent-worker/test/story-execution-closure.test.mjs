// D06 E1 16 T03 offline closure checks: in-memory fakes only, no database, Kubernetes, Temporal or network.
// Not SQL or native evidence; the real native journey is NOT RUN here.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  SUITE_MODULES,
  createInventory,
  createNativeCtxExtras,
  createTemporalClientAdapter,
  suiteModuleFor,
} from './story-execution-qualification.mjs';
import * as nativeSuite from './story-execution-fixture/native-suite.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const RUN = '33333333-3333-4333-8333-333333333333';
const WF = 'story-execution-fixture-e1-w1';
const DESC = { type: 'T', workflowId: WF, queue: 'q', operationId: 'op' };
const ARGS = ['a', 1];
const RAW = Buffer.from(JSON.stringify(ARGS));

function started(over = {}) {
  return {
    events: [
      {
        eventId: 1,
        eventType: 1,
        workflowExecutionStartedEventAttributes: {
          workflowType: { name: 'T' },
          taskQueue: { name: 'q' },
          firstExecutionRunId: RUN,
          originalExecutionRunId: RUN,
          input: {
            payloads: [
              {
                metadata: { encoding: Buffer.from('json/plain') },
                data: RAW,
              },
            ],
          },
          ...over,
        },
      },
    ],
  };
}
function fakeClient({ history = started(), runId = RUN, desc = {} } = {}) {
  const calls = [];
  return {
    calls,
    workflowService: {
      describeNamespace: async (r) => {
        calls.push(['ns', r.namespace]);
        return { namespaceInfo: { id: 'nsid' } };
      },
      getWorkflowExecutionHistory: async (r) => {
        calls.push([
          'history',
          r.execution.workflowId,
          r.execution.runId,
          r.maximumPageSize,
        ]);
        return { history };
      },
    },
    workflow: {
      start: async () => ({ firstExecutionRunId: runId }),
      getHandle: (w, r) => ({
        describe: async () => ({
          workflowId: w,
          runId: r,
          type: 'T',
          status: { name: 'COMPLETED' },
          ...desc,
        }),
      }),
    },
  };
}
const fakeJournal = () => {
  let n = 0;
  return { intent: () => (n += 1), outcome: () => {} };
};
/** Shared trusted inventory: the intent (with original bytes) is recorded BEFORE the adapter sends. */
async function started_(client, { settle = true } = {}) {
  const inventory = createInventory(fakeJournal());
  const entry = inventory.recordIntent(
    { ...DESC, kind: 'direct', namespaceId: 'nsid' },
    { startBytes: RAW },
  );
  const a = createTemporalClientAdapter({
    client,
    namespace: 'ns1',
    namespaceId: 'nsid',
    inventory,
  });
  const r = await a.start({ descriptor: DESC, args: ARGS });
  if (settle) inventory.settle(entry, 'accepted', r.runId);
  return a;
}

test('adapter verifies Run against original intent (positive)', async () => {
  const c = fakeClient();
  const a = await started_(c);
  assert.deepEqual(await a.describe(WF, RUN), {
    verified: true,
    status: 'completed',
  });
  const h = await a.history(WF, RUN);
  assert.equal(h.first.eventId, 1);
  assert.equal(Buffer.compare(h.first.rawStartBytes, h.startBytes), 0);
  assert.ok(c.calls.filter((x) => x[0] === 'history').every((x) => x[3] === 1)); // one bounded first-event read
});

test('adapter refuses wrong first event, wrong raw bytes, foreign Run', async () => {
  for (const over of [
    { workflowType: { name: 'X' } },
    { taskQueue: { name: 'other' } },
    { originalExecutionRunId: 'zzz' },
    { continuedExecutionRunId: 'prev' },
    {
      input: {
        payloads: [
          {
            metadata: { encoding: Buffer.from('json/plain') },
            data: Buffer.from('[1]'),
          },
        ],
      },
    },
    { input: { payloads: [] } },
  ]) {
    const a = await started_(fakeClient({ history: started(over) }));
    assert.equal((await a.describe(WF, RUN)).verified, false);
    await assert.rejects(a.history(WF, RUN));
  }
  const wrongEvent = started();
  wrongEvent.events[0].eventId = 2;
  const b = await started_(fakeClient({ history: wrongEvent }));
  assert.equal((await b.describe(WF, RUN)).verified, false);
  // foreign workflowId: never started through this adapter
  const c = await started_(fakeClient());
  assert.equal((await c.describe('foreign', RUN)).verified, false);
  await assert.rejects(c.history('foreign', RUN));
  // known accepted Run ID differs from the asked Run ID
  assert.equal((await c.describe(WF, 'other-run')).verified, false);
});

test('ctx extras expose describeNamespace, history, repoRoot, sourceSha', async () => {
  const c = fakeClient();
  const adapter = await started_(c);
  const sha = 'a'.repeat(40);
  const x = createNativeCtxExtras({ adapter, repoRoot: '/r', sourceSha: sha });
  assert.deepEqual(await x.describeNamespace(), { namespaceId: 'nsid' });
  assert.equal((await x.nativeHistory(WF, RUN)).first.eventId, 1);
  assert.equal(x.repoRoot, '/r');
  assert.equal(x.sourceSha, sha);
  assert.throws(() =>
    createNativeCtxExtras({ adapter, repoRoot: 'rel', sourceSha: sha }),
  );
  assert.throws(() =>
    createNativeCtxExtras({ adapter, repoRoot: '/r', sourceSha: 'abc' }),
  );
});

test('history needs trusted inventory ownership; supplied evidence is compared, never minted', async () => {
  const a = await started_(fakeClient());
  const supplied = { descriptor: DESC, startBytes: RAW };
  assert.equal((await a.history(WF, RUN, supplied)).first.eventId, 1);
  await assert.rejects(a.history('other', RUN, supplied)); // not in the inventory: supplied evidence mints nothing
  await assert.rejects(
    a.history(WF, RUN, { descriptor: DESC, startBytes: Buffer.from('[9]') }),
  );
  await assert.rejects(
    a.history(WF, RUN, {
      descriptor: { ...DESC, workflowId: 'other' },
      startBytes: RAW,
    }),
  );
  // an adapter over an EMPTY inventory owns nothing even when the supplied evidence is exact
  const empty = createTemporalClientAdapter({
    client: fakeClient(),
    namespace: 'ns1',
    inventory: createInventory(fakeJournal()),
  });
  await assert.rejects(empty.history(WF, RUN, supplied), /not owned/);
  assert.throws(
    () =>
      createTemporalClientAdapter({ client: fakeClient(), namespace: 'ns1' }),
    /inventory/,
  );
});

test('fixed native suite table, static imports only', async () => {
  for (const s of ['transport', 'recovery', 'joint'])
    assert.equal(
      suiteModuleFor(s),
      './story-execution-fixture/native-suite.mjs',
    );
  assert.equal(SUITE_MODULES.sql, './story-execution-fixture/sql-suite.mjs');
  assert.throws(() => suiteModuleFor('../x'));
  assert.deepEqual(
    [...nativeSuite.NATIVE_SUITE_IDS],
    ['transport', 'recovery', 'joint'],
  );
  const expect = {
    transport: ['native-transport', 'native'],
    recovery: ['native-recovery', 'recovery'],
    joint: ['native-joint', 'joint'],
  };
  for (const [suite, [id, family]] of Object.entries(expect)) {
    const [m] = nativeSuite.NATIVE_SCENARIOS[suite];
    assert.equal(typeof m.run, 'function');
    assert.equal(m.SCENARIO_ID, id);
    assert.equal(m.scenarioMetadata.id, id);
    assert.equal(m.scenarioMetadata.suite, family);
  }
  for (const list of Object.values(nativeSuite.NATIVE_SCENARIOS))
    for (const m of list) {
      assert.equal(typeof m.run, 'function');
      assert.equal(typeof m.SCENARIO_ID, 'string');
      assert.ok(m.scenarioMetadata);
    }
  // unknown suite and the unbuilt joint slot fail closed
  await assert.rejects(nativeSuite.run({ suite: 'sql', check() {} }));
  assert.equal(nativeSuite.NATIVE_SCENARIOS.joint.length, 1);
  const src = fs.readFileSync(
    path.join(here, 'story-execution-fixture/native-suite.mjs'),
    'utf8',
  );
  assert.ok(!/\bimport\s*\(/.test(src), 'no dynamic import');
  assert.ok(!/\brequire\s*\(/.test(src));
});
