// Specification: a paid answer outlives a short database outage (MEX-109, MEX-110, MEX-211), in real
// PostgreSQL over a wire that fails, with a scripted provider. Whatever fails, the call is sent once
// and settled once.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { ModelCallUnacknowledged } from '../../src/record/model-call.errors.js';
import type { ModelCallInput } from '../../src/record/model-call.types.js';
import {
  attemptsOf,
  callInput,
  deps,
  ledgerOf,
  newScope,
  rowOf,
  wrapped,
  type Invoker,
} from '../fixtures/call.js';
import { databaseProxy } from '../fixtures/database-proxy.js';
import { funded } from '../fixtures/funded.js';
import { rowsOf } from '../fixtures/rows.js';
import { scripted } from '../fixtures/scripted.js';
import { runModelCall, settleOpenCalls } from '../fixtures/services.js';

let fx: TestDatabase;
beforeAll(async () => {
  fx = await createTestDatabase();
});
afterAll(async () => {
  await fx.close();
});

/** A call over the failing wire, which `fail` breaks once the reply is here. */
async function overFailingWire(
  fail: (proxy: Awaited<ReturnType<typeof databaseProxy>>) => void,
  over: Partial<ModelCallInput> = {},
) {
  const f = await funded(fx);
  const scope = newScope();
  const provider = scripted([{ kind: 'answer' }]);
  const proxy = await databaseProxy(fx.urls.runtime);
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: proxy.url }),
    () => undefined,
  );
  const invoker: Invoker = wrapped(provider.invoker, {
    invoke: async (request, ctx) => {
      const outcome = await provider.invoker.invoke(request, ctx);
      fail(proxy);
      return outcome;
    },
  });
  const input = callInput(f, scope, over);
  return {
    f,
    scope,
    input,
    provider,
    proxy,
    run: () =>
      runModelCall(
        { db: database.db, invoker, clock: () => new Date() },
        input,
      ),
    close: async () => {
      await database.close();
      await proxy.close();
    },
  };
}

type Wired = Awaited<ReturnType<typeof overFailingWire>>;

/** Sent once, settled once at what the reply cost, and its answer stored once. */
async function assertKept({ f, scope, provider }: Wired) {
  assert.equal(provider.sends(), 1);
  assert.deepEqual(await ledgerOf(fx, f.operationId), ['reported']);
  const [attempt] = await rowsOf(
    fx,
    'select state, cost_microusd::text as cost from usage_attempt where operation_id = $1',
    [f.operationId],
  );
  assert.deepEqual(attempt, { state: 'settled', cost: '123' });
  assert.equal((await rowOf(fx, f.operationId))?.state, 'accepted');
  const [texts] = await rowsOf(
    fx,
    'select count(*)::int as count from stored_text where scope_id = $1',
    [scope.id],
  );
  assert.equal(texts?.count, 2);
}

describe('a settlement over a wire that fails', () => {
  it('MEX-109 a database that cannot be reached for some seconds loses no answer', async () => {
    const wired = await overFailingWire((proxy) => {
      proxy.refuse();
      setTimeout(proxy.mend, 3_000);
    });
    try {
      assert.equal((await wired.run()).kind, 'accepted');
      await assertKept(wired);
    } finally {
      await wired.close();
    }
  });

  for (const [where, what] of [
    ['request', 'a commit that never reached the server'],
    ['answer', 'a commit of which only the answer was lost'],
  ] as const) {
    it(`MEX-110 ${what} leaves the call settled once, with its answer`, async () => {
      const wired = await overFailingWire((proxy) => {
        proxy.loseNextCommit(where);
      });
      try {
        assert.equal((await wired.run()).kind, 'accepted');
        assert.equal(wired.proxy.lost(), 1);
        await assertKept(wired);
      } finally {
        await wired.close();
      }
    });
  }

  it('MEX-13 MEX-110 an estimate that recovery settled between two tries is corrected to the reported cost', async () => {
    const f = await funded(fx);
    const scope = newScope();
    const provider = scripted([{ kind: 'answer' }]);
    let recovery: Promise<void> | undefined;
    let asked = 0;
    const input = callInput(f, scope, {
      // The first ask is before the send; the second is the first try of the settlement.
      admit: () => {
        asked += 1;
        if (asked !== 2) {
          return Promise.resolve(true);
        }
        // Waits for the locks of this try, and so runs before the next one.
        recovery = settleOpenCalls(fx.db, {
          operationId: f.operationId,
          execution: f.execution,
          scope,
        });
        return Promise.reject(
          Object.assign(new Error('lock timeout'), {
            code: '55P03',
            severity: 'ERROR',
          }),
        );
      },
    });
    const result = await runModelCall(deps(fx, provider.invoker), input);
    await recovery;
    assert.equal(result.kind, 'failed');
    assert.equal(provider.sends(), 1);
    assert.deepEqual(await ledgerOf(fx, f.operationId), [
      'estimated',
      'reported',
    ]);
    const [attempt] = await rowsOf(
      fx,
      'select state, cost_microusd::text as cost from usage_attempt where operation_id = $1',
      [f.operationId],
    );
    assert.deepEqual(attempt, { state: 'settled', cost: '123' });
    const [texts] = await rowsOf(
      fx,
      'select count(*)::int as count from stored_text where scope_id = $1',
      [scope.id],
    );
    assert.equal(texts?.count, 1);
  });

  it('MEX-210 a settlement whose totals the server refuses is given up at once, with the kind of the failure', async () => {
    const f = await funded(fx);
    const provider = scripted([{ kind: 'answer' }]);
    const input = callInput(f, newScope(), {
      deadline: new Date(Date.now() + 3_000),
    });
    // The body of the settlement succeeds; what Usage writes after it does not.
    await fx.admin.query(
      'alter table usage_meter add constraint refused_total check (settled_microusd = 0) not valid',
    );
    try {
      const started = Date.now();
      await assert.rejects(
        runModelCall(deps(fx, provider.invoker), input),
        (error) => {
          assert.ok(error instanceof ModelCallUnacknowledged);
          assert.deepEqual(error.cause, { kind: 'refused', sqlstate: '23514' });
          return true;
        },
      );
      assert.ok(Date.now() - started < 3_000);
    } finally {
      await fx.admin.query(
        'alter table usage_meter drop constraint refused_total',
      );
    }
    assert.equal(provider.sends(), 1);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'authorized');
    assert.deepEqual(await ledgerOf(fx, f.operationId), []);
  });

  it('MEX-111 MEX-211 an outage longer than the tries leaves the call to be settled once, as an estimate', async () => {
    const wired = await overFailingWire(
      (proxy) => {
        proxy.refuse();
      },
      { deadline: new Date(Date.now() + 3_000) },
    );
    try {
      const started = Date.now();
      await assert.rejects(wired.run());
      assert.ok(Date.now() - started >= 5_000);
      const { f, scope, provider } = wired;
      assert.equal((await rowOf(fx, f.operationId))?.state, 'authorized');

      wired.proxy.mend();
      await settleOpenCalls(fx.db, {
        operationId: f.operationId,
        execution: f.execution,
        scope,
      });
      assert.equal(provider.sends(), 1);
      assert.deepEqual(await ledgerOf(fx, f.operationId), ['estimated']);
      const [only] = await attemptsOf(fx, f.operationId);
      assert.equal(only?.state, 'settled');
    } finally {
      await wired.close();
    }
  });
});
