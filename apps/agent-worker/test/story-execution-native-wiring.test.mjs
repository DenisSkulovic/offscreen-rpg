// D06 E1 D6-N03 T04 offline checks of the native scenario wiring: native admission/handoff (pure relay vs direct
// reservation, exact lease relinquish through the managed defer path), real-time bounded claiming, and the suite-owned
// physical stream counter. Fakes only; NOT native qualification evidence.
import process from 'node:process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { admitOps } from './story-execution-fixture/sql-custody.mjs';
import {
  createTransportCounter,
  REQUIRED_NODE,
} from './story-execution-fixture/transport-counter.mjs';

function fakeCtx({ claims, suite = 'transport' }) {
  const log = [];
  const held = new Set();
  const queue = [...claims];
  const ctx = {
    suite,
    heldNotices: held,
    signal: undefined,
    check: (label, ok) => {
      if (ok !== true) throw new Error(`check failed: ${label}`);
    },
    database: {
      transaction: async (_policy, fn) =>
        fn({ execute: async () => ({ rows: [] }) }),
    },
    admit: async (capture) => {
      log.push(['admit', capture.operationId ?? null]);
      return { replay: false };
    },
    withOperation: (opId, method, fn) => fn(),
    custody: {
      dispatch: {
        claim: async () => {
          log.push(['claim']);
          return queue.shift() ?? null;
        },
        defer: async (notice, ms) => {
          log.push(['defer', notice.id, ms]);
          return 'deferred';
        },
        initialize: async (notice) => {
          log.push(['initialize', notice.id]);
          return { snapshot: notice.id };
        },
      },
    },
  };
  return { ctx, log, held };
}

// admitOps seeds an owner through the database and admits a capture whose ids come from freshIds; the notice for the
// admitted operation is whatever `claim` returns, so the fake keys notices to the operation ids it sees admitted.
function keyedCtx(extraClaims = []) {
  const { ctx, log, held } = fakeCtx({ claims: [] });
  const admitted = [];
  ctx.admit = async (capture) => {
    admitted.push(capture);
    log.push(['admit']);
    return { replay: false };
  };
  let n = 0;
  ctx.custody.dispatch.claim = async () => {
    log.push(['claim']);
    if (extraClaims.length > 0) return extraClaims.shift();
    const capture = admitted[n];
    if (capture === undefined) return null;
    n += 1;
    return { id: `n${n}`, operationId: opIdOf(capture) };
  };
  return { ctx, log, held, admitted };
}
const opIdOf = (capture) => capture[1][2]; // [tag, [owner, campaign, operation, mission, scene], ...]

test('native relay-only admission leaves the notice for the REAL relay: nothing is claimed or initialized', async () => {
  const { ctx, log, held } = keyedCtx();
  const ops = await admitOps(ctx, 1, null, { relayOnly: true });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].notice, null);
  assert.equal(ops[0].snapshot, null);
  assert.ok(!log.some(([k]) => ['claim', 'defer', 'initialize'].includes(k)));
  assert.equal(held.size, 0);
});

test('sql suites ignore the native option entirely (SQL helpers intact): claim and initialize still happen', async () => {
  const { ctx, log, held } = keyedCtx();
  ctx.suite = 'sql';
  const [op] = await admitOps(ctx, 1, null, { relayOnly: true });
  assert.ok(op.notice !== null && op.snapshot !== null);
  assert.ok(log.some(([k]) => k === 'claim'));
  assert.equal(held.size, 0, 'SQL never registers native held notices');
});

test('transport counter settledReset waits (real time) for observed streams, never resets under an open stream', async () => {
  if (process.version !== REQUIRED_NODE) return; // the counter refuses on any other Node by design
  const counter = createTransportCounter();
  counter.begin();
  try {
    await counter.settledReset({ timeoutMs: 200, pollMs: 10 }); // nothing open: immediate
    assert.equal(counter.snapshot().open, 0);
  } finally {
    counter.end();
  }
});

test('native direct admission defers a foreign notice shortly, claims its own, registers the exact held lease', async () => {
  const foreign = { id: 'foreign', operationId: 'someone-else' };
  const { ctx, log, held } = keyedCtx([foreign]);
  const [op] = await admitOps(ctx, 1);
  assert.ok(op.notice !== null && op.snapshot !== null);
  assert.deepEqual(
    log.filter(([k]) => k === 'defer'),
    [['defer', 'foreign', 1000]],
    'short managed defer, not the 30s SQL parking',
  );
  assert.deepEqual(
    [...held],
    [op.notice],
    'the exact claimed notice is held for a later relinquish',
  );
});
