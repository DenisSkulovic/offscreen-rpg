// D06 E1 M01 offline checks of the scenario router against the REAL fault controller, wrapDatabase and composeFixture
// (SQL mode, fake database object, no connection): per-cell routing, stale-cell refusal, borrower tracking and the
// cell-derived scenario identity. Not SQL or native evidence.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import test from 'node:test';
import { SQL_SCENARIO_PLAN } from './story-execution-qualification.mjs';
import * as realSuite from './story-execution-fixture/sql-suite.mjs';
import { createScenarioRouter } from './story-execution-fixture/scenario-router.mjs';
import { createFaultController } from './story-execution-fixture/faults.mjs';
import { createInventory } from './story-execution-qualification.mjs';
import {
  composeFixture,
  createScenarioContext,
  wrapDatabase,
  wrapNativeActivities,
} from './story-execution-fixture/composition.mjs';
import { storyExecutionPolicies } from '@offscreen/story-execution/server';

const journal = { intent: () => 1, outcome: () => 1 };
const POLICY = storyExecutionPolicies.init;

function rig() {
  const router = createScenarioRouter();
  const raw = {
    started: 0,
    transaction: async (policy, run) => {
      raw.started += 1;
      return run({});
    },
  };
  const cell = (id, ms = 60_000) =>
    router.openCell({
      scenarioId: id,
      controller: createFaultController({
        journal,
        scenarioId: id,
        deadlineMs: Date.now() + ms,
        suite: 'sql',
      }),
      deadlineMs: Date.now() + ms,
    });
  return { router, raw, cell };
}

test('real composeFixture is built ONCE over the router facade and exposes sqlActivity with a cell-derived identity', async () => {
  const { router, raw, cell } = rig();
  const composition = await composeFixture({
    admission: { manifest: { suite: 'sql' } },
    db: raw,
    journal,
    controller: router.facade,
    scenarioId: 'sql-run',
  });
  assert.equal(typeof composition.sqlActivity, 'function');
  assert.equal(composition.controller, router.facade);
  const c1 = cell('sql-schema-outbox');
  const ctx1 = createScenarioContext({
    composition,
    suite: 'sql',
    scenarioId: 'sql-schema-outbox',
    deadlineMs: Date.now() + 1000,
    signal: new globalThis.AbortController().signal,
  });
  // inside the cell: scoped operation resolves to this cell; a different scenario identity is refused
  const op = randomUUID();
  await c1.run(async () => {
    assert.equal(await ctx1.withOperation(op, 'm', async () => 'ok'), 'ok');
    assert.throws(
      () =>
        composition.controller.withScenarioOperation(
          { scenarioId: 'sql-dispatch', operationId: op, method: 'm' },
          async () => 'no',
        ),
      /scenario-mismatch/,
    );
    assert.equal(router.facade.currentScenarioId(), 'sql-schema-outbox');
  });
  assert.throws(() => router.facade.currentScenarioId(), /no-scenario-cell/);
  c1.retire();
  await c1.settleBorrowers();
  await c1.close();
  await composition.close();
});

test('real fault controller through the facade: arm/consume is per cell and an unconsumed arm fails that cell only', async () => {
  const { router, raw, cell } = rig();
  const db = wrapDatabase(raw, router.facade);
  const c1 = cell('sql-schema-outbox');
  const op = randomUUID();
  await c1.run(async () => {
    const armed = router.facade.arm({
      edge: 'after-commit',
      operationId: op,
      policyName: POLICY.name,
      ordinal: 1,
      action: 'suppress-ack',
    });
    await router.facade.withScenarioOperation(
      { scenarioId: 'sql-schema-outbox', operationId: op, method: 'm' },
      async () => {
        await assert.rejects(
          () => db.transaction(POLICY, async () => 'committed'),
          /commit-unknown|acknowledgement suppressed/,
        );
      },
    );
    await armed.arrived;
  });
  c1.retire(); // consumed
  await c1.close();
  const c2 = cell('sql-dispatch');
  await c2.run(async () => {
    router.facade.arm({
      edge: 'after-commit',
      operationId: randomUUID(),
      policyName: POLICY.name,
      ordinal: 1,
      action: 'suppress-ack',
    });
  });
  assert.throws(() => c2.retire(), /armed edge not consumed/);
  assert.equal(
    c2.state,
    'open',
    'a failed retire does not pretend the cell is done',
  );
  c2.fail();
});

test('stale continuation: a closed cell refuses transactions, arms and operations even while a newer cell is open', async () => {
  const { router, raw, cell } = rig();
  const db = wrapDatabase(raw, router.facade);
  const c1 = cell('sql-schema-outbox');
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const stale = c1.run(async () => {
    await gate; // continues only after scenario two is running
    const out = [];
    for (const attempt of [
      () => db.transaction(POLICY, async () => 'ran'),
      () =>
        router.facade.arm({
          edge: 'before-tx',
          operationId: randomUUID(),
          policyName: POLICY.name,
          ordinal: 1,
          action: 'pause',
        }),
      () =>
        router.facade.withScenarioOperation(
          {
            scenarioId: 'sql-schema-outbox',
            operationId: randomUUID(),
            method: 'm',
          },
          async () => 'ran',
        ),
    ]) {
      try {
        await attempt();
        out.push('ran');
      } catch (e) {
        out.push(e.code);
      }
    }
    return out;
  });
  c1.retire();
  await c1.close();
  const c2 = cell('sql-dispatch');
  await c2.run(async () => {
    release();
    assert.deepEqual(await stale, [
      'transaction:cell-closed',
      'arm:cell-closed',
      'withScenarioOperation:cell-closed',
    ]);
    assert.equal(
      raw.started,
      0,
      'the stale transaction never reached the pool',
    );
    assert.equal(
      router.facade.currentScenarioId(),
      'sql-dispatch',
      'the live cell is untouched',
    );
  });
  c2.retire();
  await c2.close();
});

test('only one cell is open at a time and scenario identities are never reused', async () => {
  const { router, cell } = rig();
  const c1 = cell('sql-schema-outbox');
  assert.throws(() => cell('sql-dispatch'), /cell-still-open/);
  c1.retire();
  await c1.close();
  assert.throws(() => cell('sql-schema-outbox'), /scenario-id-reused/);
  assert.deepEqual(router.cells(), ['sql-schema-outbox']);
});

test('borrowers: a rejected Promise.all leaves its pending sibling visible; drain waits for it, retire does not hide it', async () => {
  const { router, raw, cell } = rig();
  const db = wrapDatabase(raw, router.facade);
  let finish;
  raw.transaction = (policy, run) => {
    raw.started += 1;
    return run === 'hang'
      ? new Promise((r) => {
          finish = r;
        })
      : run({});
  };
  const c1 = cell('sql-schema-outbox');
  await assert.rejects(
    () =>
      c1.run(() =>
        Promise.all([
          db
            .transaction(POLICY, async () => {
              throw new Error('first rejects');
            })
            .then(
              () => 'x',
              (e) => {
                throw e;
              },
            ),
          db.transaction(POLICY, 'hang'),
        ]),
      ),
    /first rejects/,
  );
  assert.equal(
    c1.borrowers,
    1,
    'the sibling is still tracked after the scenario promise already rejected',
  );
  assert.equal(router.unsettledBorrowers(), 1);
  let drained = false;
  const d = router.facade.drain().then(() => {
    drained = true;
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(
    drained,
    false,
    'drain does not report settlement while the sibling is pending',
  );
  finish();
  await d;
  assert.equal(c1.borrowers, 0);
  c1.fail();
});

test('outside any cell a scenario transaction is refused, never passed through to the raw database', async () => {
  const { router, raw } = rig();
  const db = wrapDatabase(raw, router.facade);
  await assert.rejects(
    () => db.transaction(POLICY, async () => 'diag'),
    /transaction:no-scenario-cell/,
  );
  assert.equal(raw.started, 0);
  assert.throws(() => router.facade.currentScope(), /no-scenario-cell/);
  assert.throws(() => router.facade.arm({}), /no-scenario-cell/);
  await router.facade.drain();
});

test('the maintained SQL suite declares exactly the runner plan: four fixed scenarios, ids and gates, in order', () => {
  assert.deepEqual(
    realSuite.SQL_SCENARIOS.map((m) => [
      m.SCENARIO_ID,
      m.scenarioMetadata.id,
      m.scenarioMetadata.suite,
      [...m.scenarioMetadata.assertions],
    ]),
    SQL_SCENARIO_PLAN.map((p) => [p.id, p.id, 'sql', [...p.assertions]]),
  );
  assert.ok(realSuite.SQL_SCENARIOS.every((m) => typeof m.run === 'function'));
  assert.deepEqual(
    SQL_SCENARIO_PLAN.map((p) => p.assertions[0]),
    ['D6-A2', 'D6-A3', 'D6-A4', 'D6-A5'],
  );
});

// ---------- review revision: composition admit/inspect custody and post-barrier admission ----------

async function composed(rigged) {
  return composeFixture({
    admission: { manifest: { suite: 'sql' } },
    db: rigged.raw,
    journal,
    controller: rigged.router.facade,
    scenarioId: 'sql-run',
  });
}

test('real composition admit and inspect: stale and context-less calls never reach the raw database', async () => {
  const r = rig();
  const composition = await composed(r);
  const c1 = r.cell('sql-schema-outbox');
  const stale = [];
  await c1.run(async () => {
    stale.push(
      () => composition.admit({}),
      () => composition.inspect(randomUUID()),
    );
  });
  // no scenario context at all
  await assert.rejects(
    () => composition.admit({}),
    /transaction:no-scenario-cell/,
  );
  await assert.rejects(
    () => composition.inspect(randomUUID()),
    /transaction:no-scenario-cell/,
  );
  assert.equal(
    r.raw.started,
    0,
    'context-less calls never borrowed a transaction',
  );
  // stale: the same functions invoked from a context that is no longer open
  c1.retire();
  await c1.close();
  const c2 = r.cell('sql-dispatch');
  await c1.run(async () => {
    for (const call of stale)
      await assert.rejects(call, /transaction:cell-closed/);
  });
  assert.equal(r.raw.started, 0, 'stale calls never reached the raw database');
  // a live cell DOES reach it (the fake transaction then fails on the fake tx, which is irrelevant here)
  await c2.run(async () => {
    await composition.inspect(randomUUID()).catch(() => undefined);
  });
  assert.equal(r.raw.started, 1);
  c2.fail();
});

test('real composition admit: a pending actual borrower stays visible after sibling rejection and blocks settlement', async () => {
  const r = rig();
  let finish;
  r.raw.transaction = () => {
    r.raw.started += 1;
    return new Promise((resolve) => {
      finish = () => resolve(undefined);
    });
  };
  const composition = await composed(r);
  const c1 = r.cell('sql-schema-outbox');
  await assert.rejects(
    () =>
      c1.run(() =>
        Promise.all([
          composition.admit({}),
          Promise.reject(new Error('sibling rejected first')),
        ]),
      ),
    /sibling rejected first/,
  );
  assert.equal(
    c1.borrowers,
    1,
    'the composition transaction is still a tracked borrower',
  );
  let settled = false;
  const w = c1.settleBorrowers().then(() => {
    settled = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  finish();
  await w;
  assert.equal(c1.borrowers, 0);
  c1.fail();
});

test('after an awaited beforeTx barrier the scenario admission is re-checked before the actual borrow', async () => {
  const r = rig();
  const db = wrapDatabase(r.raw, r.router.facade);
  const c1 = r.cell('sql-schema-outbox');
  const op = randomUUID();
  let armed;
  const attempt = c1.run(async () => {
    armed = r.router.facade.arm({
      edge: 'before-tx',
      operationId: op,
      policyName: POLICY.name,
      ordinal: 1,
      action: 'pause',
    });
    return r.router.facade.withScenarioOperation(
      { scenarioId: 'sql-schema-outbox', operationId: op, method: 'm' },
      () => db.transaction(POLICY, async () => 'ran'),
    );
  });
  await armed.arrived; // the transaction is parked at the barrier
  c1.retire(); // the scenario is no longer admitted (arms are consumed: the barrier already matched)
  armed.release();
  await assert.rejects(attempt, /transaction:cell-closing/);
  assert.equal(
    r.raw.started,
    0,
    'the barrier resumed but the actual borrow was refused',
  );
  c1.fail();
});

test('single-controller behavior is preserved: with a plain fault controller admit/inspect still use the raw database', async () => {
  const raw = {
    started: 0,
    transaction: async () => {
      raw.started += 1;
      throw new Error('fake tx');
    },
  };
  const controller = createFaultController({
    journal,
    scenarioId: 'solo',
    deadlineMs: Date.now() + 1000,
    suite: 'sql',
  });
  const composition = await composeFixture({
    admission: { manifest: { suite: 'sql' } },
    db: raw,
    journal,
    controller,
    scenarioId: 'solo',
  });
  await assert.rejects(() => composition.admit({}), /fake tx/);
  await assert.rejects(() => composition.inspect(randomUUID()), /fake tx/);
  assert.equal(raw.started, 2);
});

// ---- D6-N03: SDK Activity callbacks enter the originating scenario cell through the generation's registration ----

function nativeActivityRig() {
  const { router, cell } = rig();
  const inventory = createInventory(journal);
  const own = (scenarioId, workflowId, runId) => {
    const e = inventory.recordIntent({ scenarioId, kind: 'relay', workflowId });
    inventory.settle(e, 'accepted', runId);
  };
  let current = { workflowId: 'w1', runId: 'r1' };
  const Context = {
    current: () => ({
      info: {
        workflowExecution: current,
        activityId: 'fixture.gate.v1',
        activityType: 'gate',
        attempt: 1,
      },
    }),
  };
  const gateOpen = { release: null };
  const inner = {
    gate: async () => {
      if (gateOpen.release !== null) await gateOpen.release;
      return router.facade.currentScenarioId();
    },
  };
  const registration = wrapNativeActivities({
    inner,
    controller: router.facade,
    translateFailure: (error) => error,
    Context,
    inventory,
  });
  return {
    router,
    cell,
    own,
    registration,
    gateOpen,
    at: (workflowId, runId) => {
      current = { workflowId, runId };
    },
  };
}

test('native callback outside every cell enters the cell that OWNS its Run, never a global current scenario', async () => {
  const r = nativeActivityRig();
  const a = r.cell('native-a');
  r.own('native-a', 'w1', 'r1');
  const got = await r.registration.gate({ operationId: 'op-1' });
  assert.equal(
    got,
    'native-a',
    'cell derived from the inventory entry of this exact Run',
  );
  a.retire();
  await assert.rejects(
    () => r.registration.gate({ operationId: 'op-1' }),
    /cell-entry:cell-closing/,
    'a retired cell refuses new Activity work',
  );
  await a.close();
  await assert.rejects(
    () => r.registration.gate({ operationId: 'op-1' }),
    /cell-entry:cell-closed/,
  );
});

test('native callback for an unowned or unknown Run is refused before any controller edge', async () => {
  const r = nativeActivityRig();
  r.cell('native-a');
  r.at('w-unknown', 'r-unknown');
  await assert.rejects(
    () => r.registration.gate({ operationId: 'op-1' }),
    /Run not owned by a cell/,
  );
  r.own('native-gone', 'w2', 'r2');
  r.at('w2', 'r2');
  await assert.rejects(
    () => r.registration.gate({ operationId: 'op-2' }),
    /cell-entry:unknown-cell/,
  );
});

test('the whole Activity promise is a borrower of its cell until it settles', async () => {
  const r = nativeActivityRig();
  const a = r.cell('native-a');
  r.own('native-a', 'w1', 'r1');
  let release;
  r.gateOpen.release = new Promise((resolve) => {
    release = resolve;
  });
  const pending = r.registration.gate({ operationId: 'op-1' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.borrowers, 1);
  release();
  assert.equal(await pending, 'native-a');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.borrowers, 0);
});

test('a second scenario cell never receives the first scenario Run callbacks', async () => {
  const r = nativeActivityRig();
  const a = r.cell('native-a');
  r.own('native-a', 'w1', 'r1');
  a.retire();
  await a.close();
  r.cell('native-b'); // a different cell is open now; the old Run must NOT migrate into it
  await assert.rejects(
    () => r.registration.gate({ operationId: 'op-1' }),
    /cell-entry:cell-closed/,
  );
});
