// Specification: one funded model call (MEX-1 to MEX-27), in real PostgreSQL with the real
// migration history and a scripted provider. Each test makes its own operation and scope.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { jsonSchema, tool } from 'ai';
import { sql } from 'drizzle-orm';
import type { StepOutcome } from '@offscreen/models/execution';
import { eraseScope, readTexts } from '@offscreen/text-versioning/store';
import {
  financeTransaction,
  settleAttempt,
} from '@offscreen/usage/composition';
import { runModelCall } from '../../src/call.js';
import { everyCallAccepted, settleOpenCalls } from '../../src/recovery.js';
import { ModelCallUnacknowledged } from '../../src/types.js';
import {
  attemptsOf,
  callInput,
  deps,
  newScope,
  rowOf,
  settlementKinds,
  wrapped,
} from '../fixtures/call.js';
import { funded, setPlatformFrozen } from '../fixtures/funded.js';
import { provision, type Fixture } from '../fixtures/postgres.js';
import { scripted, type Step } from '../fixtures/scripted.js';

let fx: Fixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

const ANSWER: Step = { kind: 'answer' };

async function setup(steps: readonly Step[] = [ANSWER, ANSWER]) {
  return {
    f: await funded(fx),
    scope: newScope(),
    provider: await scripted(steps),
  };
}

const costOf = async (operationId: string) => {
  const [row] = await fx.sql(
    'select cost_basis as basis, cost_microusd::text as cost from usage_attempt where operation_id = $1',
    [operationId],
  );
  return { basis: row?.basis, cost: row?.cost };
};

describe('the call and its record', () => {
  it('MEX-1 MEX-5 MEX-8 MEX-13 MEX-16 a call is reserved, authorized, sent once and settled; its replay never sends or charges again (MEX-17)', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    const first = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(first.kind, 'accepted');
    assert.equal(provider.sends(), 1);
    const settled = await attemptsOf(fx, f.operationId);
    assert.equal(settled.length, 1);
    const [only] = settled;
    assert.ok(only);
    assert.equal(only.state, 'settled');
    assert.equal(only.authorized, true);
    assert.equal(only.effectId, provider.effectIds()[0]);
    const kinds = await settlementKinds(fx, f.operationId);
    assert.equal(kinds.at(-1), 'charged');

    const again = await runModelCall(deps(fx, provider.invoker), input);
    assert.deepEqual(again, first);
    assert.equal(provider.sends(), 1);
    assert.deepEqual(await attemptsOf(fx, f.operationId), settled);
    assert.deepEqual(await settlementKinds(fx, f.operationId), kinds);
    const row = await rowOf(fx, f.operationId);
    assert.equal(row?.state, 'accepted');
    assert.match(String(row.reservation_key), /^model-call\/[0-9a-f-]{36}\/1$/);
  });

  it('MEX-2 the exact input is stored in the scope and the deadline is fixed before the send; a replay keeps the stored deadline', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    await runModelCall(deps(fx, provider.invoker), input);
    const row = await rowOf(fx, f.operationId);
    const inputTextId = String(row?.input_text_id);
    const read = await readTexts(fx.runtime, scope.id, [inputTextId]);
    assert.deepEqual(read[0], {
      id: inputTextId,
      state: 'present',
      text: input.inputText,
    });
    const stored = Number(row?.deadline_ms);
    assert.equal(stored, input.deadline.getTime());
    await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, scope, { deadline: new Date(Date.now() + 999_000) }),
    );
    const after = await rowOf(fx, f.operationId);
    assert.equal(after?.deadline_ms, row?.deadline_ms);
  });

  it('MEX-2 a call whose input cannot be stored is not sent: an erased scope cancels it', async () => {
    const { f, scope, provider } = await setup();
    await fx.runtime.transaction(async (tx) => {
      await scope.lock(tx);
      await eraseScope(tx, scope.id);
    });
    const result = await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, scope),
    );
    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.equal(provider.sends(), 0);
    assert.deepEqual(await attemptsOf(fx, f.operationId), []);
  });

  it('MEX-3 a call naming another scope for its operation throws before any lock, write, read or send', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    const before = await fx.sql('select count(*)::int as n from stored_text');
    let locked = false;
    const other = {
      id: randomUUID(),
      lock: () => {
        locked = true;
        return Promise.resolve();
      },
    };
    for (const ordinal of [1, 2]) {
      await assert.rejects(
        runModelCall(
          deps(fx, provider.invoker),
          callInput(f, other, { ordinal }),
        ),
        /another scope/,
      );
    }
    assert.equal(locked, false);
    assert.equal(provider.sends(), 1);
    assert.deepEqual(
      await fx.sql('select count(*)::int as n from stored_text'),
      before,
    );
    assert.equal(
      (await fx.sql('select 1 from text_scope where id = $1', [other.id]))
        .length,
      0,
    );
  });
});

describe('scope binding and settlement under the lock', () => {
  it('MEX-3 two concurrent first calls of one operation in different scopes leave exactly one row; the other throws', async () => {
    const { f, provider } = await setup();
    const runs = await Promise.allSettled(
      [newScope(), newScope()].map((scope) =>
        runModelCall(deps(fx, provider.invoker), callInput(f, scope)),
      ),
    );
    const rows = await fx.sql(
      'select scope_id from model_call where operation_id = $1',
      [f.operationId],
    );
    assert.equal(rows.length, 1);
    const rejected = runs.filter((run) => run.status === 'rejected');
    assert.equal(rejected.length, 1);
    assert.match(String(rejected[0]?.reason), /another scope/);
  });

  it('MEX-15 MEX-7 admit read in the settlement transaction: false after the send settles the call as cancelled, never accepted', async () => {
    const tools: Step = {
      kind: 'tools',
      calls: [{ name: 'echo', input: { text: 'x' } }],
    };
    const { f, scope, provider } = await setup([tools]);
    let admitted = true;
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const outcome = await provider.invoker.invoke(request, ctx);
        admitted = false;
        return outcome;
      },
    });
    const input = callInput(f, scope, {
      admit: () => Promise.resolve(admitted),
    });
    const result = await runModelCall(deps(fx, invoker), {
      ...input,
      request: {
        ...input.request,
        toolChoice: 'auto',
        tools: {
          echo: tool({
            description: 'echo',
            inputSchema: jsonSchema({ type: 'object' }),
          }),
        },
      },
    });
    assert.equal(result.kind, 'failed');
    assert.equal(result.reason, 'cancelled');
    assert.equal(result.unusedCalls?.[0]?.toolName, 'echo');
    assert.equal(provider.sends(), 1);
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
    const row = await rowOf(fx, f.operationId);
    assert.ok(row);
    assert.equal(row.state, 'settled');
    assert.equal(row.result_text_id, null);
  });
});

describe('release that Usage does not acknowledge, and the settled result', () => {
  it('MEX-8 a refused admit whose release Usage does not acknowledge leaves the call held, with its row unchanged', async () => {
    const { f, scope, provider } = await setup();
    const result = await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, scope, {
        admit: async (tx) => {
          // Usage then refuses the plain release of an authorized attempt.
          await tx.execute(
            sql`update usage_attempt set state = 'authorized', authorized_at = now() where operation_id = ${f.operationId}`,
          );
          return false;
        },
      }),
    );
    assert.deepEqual(result, { kind: 'held' });
    assert.equal(provider.sends(), 0);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'reserved');
  });

  it('MEX-16 the accepted result keeps the provider token counts, and a replay returns the same', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    const first = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(first.kind, 'accepted');
    const stored: unknown = JSON.parse(first.resultText);
    assert.deepEqual(Reflect.get(Object(stored), 'usage'), {
      inputTokens: 4,
      outputTokens: 3,
    });
    assert.deepEqual(
      await runModelCall(deps(fx, provider.invoker), input),
      first,
    );
  });

  it('MEX-16 an attempt that is not clear at settlement stores no result and the call is held', async () => {
    const { f, scope, provider } = await setup();
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const outcome = await provider.invoker.invoke(request, ctx);
        await fx.sql(
          `insert into usage_flag (attempt_id, kind) select id, 'amount_conflict' from usage_attempt where operation_id = $1`,
          [f.operationId],
        );
        return outcome;
      },
    });
    const result = await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.deepEqual(result, { kind: 'held' });
    const row = await rowOf(fx, f.operationId);
    assert.ok(row);
    assert.equal(row.state, 'held');
    assert.equal(row.result_text_id, null);
  });
});

describe('dispatch', () => {
  it('MEX-4 a request whose two serializations differ is not sent and reserves nothing', async () => {
    const { f, scope, provider } = await setup();
    let n = 0;
    const invoker = wrapped(provider.invoker, {
      prepareWire: async (request) => {
        const wire = await provider.invoker.prepareWire(request);
        n += 1;
        return n % 2 === 0 ? { ...wire, sha256: 'f'.repeat(64) } : wire;
      },
    });
    const result = await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.deepEqual(result, { kind: 'failed', reason: 'model_failure' });
    assert.equal(provider.sends(), 0);
    assert.deepEqual(await attemptsOf(fx, f.operationId), []);
  });

  it('MEX-6 MEX-7 admit runs after the finance lock and the scope lock; false releases in the same transaction and sends nothing', async () => {
    const { f, scope, provider } = await setup();
    const order: string[] = [];
    const locking = {
      id: scope.id,
      lock: async (tx: Parameters<typeof scope.lock>[0]) => {
        order.push('lock');
        await scope.lock(tx);
      },
    };
    const result = await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, locking, {
        admit: () => {
          order.push('admit');
          return Promise.resolve(false);
        },
      }),
    );
    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.equal(provider.sends(), 0);
    const [attempt] = await attemptsOf(fx, f.operationId);
    assert.equal(attempt?.state, 'released');
    assert.equal(attempt.authorized, false);
    assert.equal(order.at(-1), 'admit');
    assert.equal(order.at(-2), 'lock');
  });

  it('MEX-5 a call reserved while spending is frozen ends paused, unsent and unreserved', async () => {
    const { f, scope, provider } = await setup();
    await setPlatformFrozen(fx, true);
    try {
      const result = await runModelCall(
        deps(fx, provider.invoker),
        callInput(f, scope),
      );
      assert.deepEqual(result, { kind: 'failed', reason: 'paused' });
      assert.equal(provider.sends(), 0);
      assert.deepEqual(await attemptsOf(fx, f.operationId), []);
    } finally {
      await setPlatformFrozen(fx, false);
    }
  });

  it('MEX-6 a freeze before the authorization releases the reservation and the call ends paused', async () => {
    const { f, scope, provider } = await setup();
    try {
      const result = await runModelCall(
        deps(fx, provider.invoker),
        callInput(f, scope, {
          admit: async () => {
            await setPlatformFrozen(fx, true);
            return true;
          },
        }),
      );
      assert.deepEqual(result, { kind: 'failed', reason: 'paused' });
      assert.equal(provider.sends(), 0);
      const [attempt] = await attemptsOf(fx, f.operationId);
      assert.equal(attempt?.state, 'released');
    } finally {
      await setPlatformFrozen(fx, false);
    }
  });

  it('MEX-8 a cancelled call is released exactly once and never sent', async () => {
    const { f, scope, provider } = await setup();
    const abort = new AbortController();
    abort.abort();
    const input = callInput(f, scope);
    const result = await runModelCall(deps(fx, provider.invoker), {
      ...input,
      request: { ...input.request, abortSignal: abort.signal },
    });
    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.equal(provider.sends(), 0);
    assert.deepEqual(
      (await attemptsOf(fx, f.operationId)).map((a) => a.state),
      ['released'],
    );
  });

  it('MEX-5 a route the allocation does not cover fails the call unsent as a logged configuration fault', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope, {
      route: {
        source: 'llm',
        provider: 'openrouter',
        item: 'other',
        host: 'h',
      },
    });
    const logged: string[] = [];
    const error = console.error;
    console.error = (line: string) => logged.push(line);
    try {
      assert.deepEqual(await runModelCall(deps(fx, provider.invoker), input), {
        kind: 'failed',
        reason: 'model_failure',
      });
    } finally {
      console.error = error;
    }
    assert.equal(provider.sends(), 0);
    assert.deepEqual(await attemptsOf(fx, f.operationId), []);
    assert.ok(logged.some((line) => line.includes('configuration fault')));
  });

  it('MEX-9 a call that reaches its deadline before its send is never sent and never authorized', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope, { deadline: new Date(Date.now() - 1) });
    assert.deepEqual(await runModelCall(deps(fx, provider.invoker), input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.equal(provider.sends(), 0);
    assert.deepEqual(await attemptsOf(fx, f.operationId), []);

    let late = false;
    const invoker = wrapped(provider.invoker, {
      prepareWire: async (request) => {
        const wire = await provider.invoker.prepareWire(request);
        late = true;
        return wire;
      },
    });
    const second = await funded(fx);
    const result = await runModelCall(
      {
        ...deps(fx, invoker),
        clock: () => new Date(late ? Date.now() + 120_000 : Date.now()),
      },
      callInput(second, scope),
    );
    assert.deepEqual(result, { kind: 'failed', reason: 'deadline' });
    assert.equal(provider.sends(), 0);
    const [attempt] = await attemptsOf(fx, second.operationId);
    assert.equal(attempt?.state, 'released');
    assert.equal(attempt.authorized, false);
  });

  it('MEX-10 a call proven unsent is released once, and a later run reserves again under the next key and sends once', async () => {
    const { f, scope, provider } = await setup();
    let withheld = true;
    const invoker = wrapped(provider.invoker, {
      invoke: (request, ctx) =>
        provider.invoker.invoke(request, {
          ...ctx,
          consume: (bytes) => !withheld && ctx.consume(bytes),
        }),
    });
    const input = callInput(f, scope);
    assert.deepEqual(await runModelCall(deps(fx, invoker), input), {
      kind: 'released',
    });
    assert.equal(provider.sends(), 0);
    withheld = false;
    const result = await runModelCall(deps(fx, invoker), input);
    assert.equal(result.kind, 'accepted');
    assert.equal(provider.sends(), 1);
    const attempts = await attemptsOf(fx, f.operationId);
    assert.deepEqual(
      attempts.map((a) => [a.state, a.authorized, a.key.slice(-2)]),
      [
        ['released', true, '/1'],
        ['settled', true, '/2'],
      ],
    );
  });

  it('MEX-11 no database transaction is open while the provider is called', async () => {
    const { f, scope, provider } = await setup();
    let open = -1;
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const [row] = await fx.sql(
          `select count(*)::int as n from pg_stat_activity
            where datname = current_database() and pid <> pg_backend_pid()
              and state like 'idle in transaction%'`,
        );
        open = Number(row?.n);
        return provider.invoker.invoke(request, ctx);
      },
    });
    await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.equal(open, 0);
  });

  it('MEX-20 MEX-26 concurrent runs of one call obtain one send permit', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    const runs = await Promise.allSettled(
      [1, 2, 3].map(() => runModelCall(deps(fx, provider.invoker), input)),
    );
    for (const run of runs) {
      if (run.status === 'rejected') {
        assert.ok(run.reason instanceof ModelCallUnacknowledged);
      }
    }
    assert.equal(provider.sends(), 1);
    assert.equal(
      (await attemptsOf(fx, f.operationId)).filter((a) => a.authorized).length,
      1,
    );
  });

  it('MEX-20 a transition Usage cannot acknowledge fails with ModelCallUnacknowledged, and running again continues from the record', async () => {
    const { f, scope, provider } = await setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const blocker = financeTransaction(fx.owner, async () => {
      entered();
      await held;
    });
    await inside;
    const input = callInput(f, scope);
    try {
      await assert.rejects(
        runModelCall(deps(fx, provider.invoker), input),
        ModelCallUnacknowledged,
      );
    } finally {
      release();
      await blocker;
    }
    assert.equal(provider.sends(), 0);
    const result = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(result.kind, 'accepted');
    assert.equal(provider.sends(), 1);
  });
});

describe('provider identity and settlement', () => {
  it('MEX-12 MEX-13 the provider id is reported as unknown during the stream, then the charge resolves it', async () => {
    const { f, scope, provider } = await setup();
    const result = await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, scope),
    );
    assert.equal(result.kind, 'accepted');
    assert.deepEqual(await settlementKinds(fx, f.operationId), [
      'unknown',
      'charged',
    ]);
  });

  it('MEX-12 a failed early report is tolerated: the final settlement still carries the id', async () => {
    const { f, scope, provider } = await setup();
    const invoker = wrapped(provider.invoker, {
      invoke: (request, ctx) =>
        provider.invoker.invoke(request, {
          ...ctx,
          onEffectId: () => ctx.onEffectId?.(''),
        }),
    });
    const result = await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.equal(result.kind, 'accepted');
    assert.deepEqual(await settlementKinds(fx, f.operationId), ['charged']);
  });

  it('MEX-12 MEX-13 an unknown report after the charge changes nothing, in either commit order', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    const result = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(result.kind, 'accepted');
    const [attempt] = await fx.sql(
      'select id from usage_attempt where operation_id = $1',
      [f.operationId],
    );
    const late = await financeTransaction(fx.runtime, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId: String(attempt?.id),
        outcome: { kind: 'unknown', effectId: provider.effectIds()[0] ?? '' },
      }),
    );
    assert.equal(late.status, 'committed');
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
    assert.deepEqual(
      await runModelCall(deps(fx, provider.invoker), input),
      result,
    );
  });

  it('MEX-14 MEX-27 two different effect ids settle the reservation as an estimate and the reply is used', async () => {
    const { f, scope, provider } = await setup([{ kind: 'conflicting_ids' }]);
    const input = callInput(f, scope);
    const first = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(first.kind, 'accepted');
    assert.deepEqual(
      await runModelCall(deps(fx, provider.invoker), input),
      first,
    );
    assert.equal(provider.sends(), 1);
    assert.deepEqual(await costOf(f.operationId), {
      basis: 'estimated',
      cost: '1000',
    });
    // Neither id is kept, the early one included, so no record is ever read (MEX-14).
    assert.deepEqual(
      await fx.sql(
        'select effect_id, reconcile_after from usage_attempt where operation_id = $1',
        [f.operationId],
      ),
      [{ effect_id: null, reconcile_after: null }],
    );
  });

  it('MEX-13 MEX-27 a complete reply that states nothing is used, settled at the reservation, and no record is read', async () => {
    const { f, scope, provider } = await setup([{ kind: 'unknown_outcome' }]);
    const input = callInput(f, scope);
    const first = await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(first.kind, 'accepted');
    assert.deepEqual(
      await runModelCall(deps(fx, provider.invoker), input),
      first,
    );
    assert.equal(provider.sends(), 1);
    assert.equal(provider.reads(), 0);
    assert.deepEqual(await costOf(f.operationId), {
      basis: 'estimated',
      cost: '1000',
    });
  });

  it('MEX-10 MEX-12 an early-reported id makes a notSent release refuse: the call is held, not released', async () => {
    const { f, scope, provider } = await setup();
    const invoker = wrapped(provider.invoker, {
      invoke: async (_request, ctx): Promise<StepOutcome> => {
        await ctx.onEffectId?.('provider-id-1');
        return Promise.resolve({
          result: { kind: 'refused', code: 'not-sent' },
          possiblySent: false,
          cleanup: 'confirmed',
        });
      },
    });
    const result = await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.deepEqual(result, { kind: 'held' });
    const [attempt] = await attemptsOf(fx, f.operationId);
    assert.notEqual(attempt?.state, 'released');
    assert.equal(attempt?.effectId, 'provider-id-1');
  });

  it('MEX-15 an invalid output of a sent call still settles the charge and fails the step', async () => {
    const { f, scope, provider } = await setup();
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => ({
        ...(await provider.invoker.invoke(request, ctx)),
        result: { kind: 'failed', code: 'invalid-output' },
      }),
    });
    const result = await runModelCall(deps(fx, invoker), callInput(f, scope));
    assert.deepEqual(result, { kind: 'failed', reason: 'model_failure' });
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
    assert.equal((await rowOf(fx, f.operationId))?.state, 'settled');
  });

  it('MEX-15 MEX-25 a scope erased during the send still settles, and the proposals come back unused', async () => {
    const tools: Step = {
      kind: 'tools',
      calls: [{ name: 'echo', input: { text: 'x' } }],
    };
    const { f, scope, provider } = await setup([tools]);
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const outcome = await provider.invoker.invoke(request, ctx);
        await fx.runtime.transaction(async (tx) => {
          await scope.lock(tx);
          await eraseScope(tx, scope.id);
        });
        return outcome;
      },
    });
    const input = callInput(f, scope);
    const result = await runModelCall(deps(fx, invoker), {
      ...input,
      request: {
        ...input.request,
        toolChoice: 'auto',
        tools: {
          echo: tool({
            description: 'echo',
            inputSchema: jsonSchema({ type: 'object' }),
          }),
        },
      },
    });
    assert.equal(result.kind, 'failed');
    assert.equal(result.reason, 'cancelled');
    assert.equal(result.unusedCalls?.[0]?.toolName, 'echo');
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
    assert.equal((await rowOf(fx, f.operationId))?.state, 'settled');
  });

  it('MEX-15 a call cancelled during the send settles as cancelled', async () => {
    const { f, scope, provider } = await setup();
    const abort = new AbortController();
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const outcome = await provider.invoker.invoke(request, ctx);
        abort.abort();
        return outcome;
      },
    });
    const input = callInput(f, scope);
    const result = await runModelCall(deps(fx, invoker), {
      ...input,
      request: { ...input.request, abortSignal: abort.signal },
    });
    assert.equal(result.kind === 'failed' && result.reason, 'cancelled');
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
  });

  it('MEX-17 MEX-25 a replay of an accepted call whose scope was later erased is held; the row and Usage records stay', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    assert.equal(
      (await runModelCall(deps(fx, provider.invoker), input)).kind,
      'accepted',
    );
    await fx.runtime.transaction(async (tx) => {
      await scope.lock(tx);
      await eraseScope(tx, scope.id);
    });
    assert.deepEqual(await runModelCall(deps(fx, provider.invoker), input), {
      kind: 'held',
    });
    assert.equal(provider.sends(), 1);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'accepted');
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
  });

  it('MEX-17 a replay is held while Usage does not report the attempt clear', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    await runModelCall(deps(fx, provider.invoker), input);
    await fx.sql(
      `insert into usage_flag (attempt_id, kind) select id, 'unknown_outcome' from usage_attempt where operation_id = $1
         on conflict (attempt_id, kind) do update set resolved_at = null, resolved_by = null, reason = null`,
      [f.operationId],
    );
    assert.deepEqual(await runModelCall(deps(fx, provider.invoker), input), {
      kind: 'held',
    });
  });
});

describe('recovery', () => {
  it('MEX-18 MEX-19 a call whose process died mid-call is freed by the next recovery pass', async () => {
    const { f, scope, provider } = await setup();
    const died = wrapped(provider.invoker, {
      invoke: (_request, ctx) => {
        ctx.consume(new Uint8Array());
        return Promise.reject(new Error('the process died'));
      },
    });
    await assert.rejects(
      runModelCall(deps(fx, died), callInput(f, scope)),
      /the process died/,
    );
    assert.equal((await rowOf(fx, f.operationId))?.state, 'authorized');
    const open = { operationId: f.operationId, execution: f.execution, scope };
    assert.equal(await settleOpenCalls(fx.runtime, open), true);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'settled');
    assert.deepEqual(await costOf(f.operationId), {
      basis: 'estimated',
      cost: '1000',
    });
    assert.equal(await everyCallAccepted(fx.runtime, f.operationId), false);
  });

  it('MEX-19 every call accepted is true once the calls hold their results', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    assert.equal(await everyCallAccepted(fx.runtime, f.operationId), true);
  });

  it('MEX-3 resolving the calls of an operation under another scope throws before any lock', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    let locked = false;
    await assert.rejects(
      settleOpenCalls(fx.runtime, {
        operationId: f.operationId,
        execution: f.execution,
        scope: {
          id: randomUUID(),
          lock: () => {
            locked = true;
            return Promise.resolve();
          },
        },
      }),
      /another scope/,
    );
    assert.equal(locked, false);
  });
});

describe('owned data', () => {
  it('MEX-23 the row is unique by operation and ordinal and by reservation key, its states are closed and its texts belong to its scope', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    const row = await rowOf(fx, f.operationId);
    const copy = (over: Record<string, unknown>) =>
      fx.sql(
        `insert into model_call (id, operation_id, ordinal, scope_id, deadline, input_text_id, reservation_key, state)
         values ($1, $2, $3, $4, now(), $5, $6, $7)`,
        [
          randomUUID(),
          f.operationId,
          over.ordinal ?? 2,
          over.scope ?? scope.id,
          row?.input_text_id,
          over.key ?? 'k-2',
          over.state ?? 'recorded',
        ],
      );
    await assert.rejects(copy({ ordinal: 1 }), { code: '23505' });
    await assert.rejects(copy({ key: row?.reservation_key }), {
      code: '23505',
    });
    await assert.rejects(copy({ state: 'pending' }), { code: '23514' });
    const stranger = randomUUID();
    await fx.sql('insert into text_scope (id) values ($1)', [stranger]);
    await assert.rejects(copy({ scope: stranger }), { code: '23503' });
    await assert.rejects(copy({ ordinal: 0 }), { code: '23514' });
  });
});
