// Specification: one funded model call (MEX-1 to MEX-27), in real PostgreSQL with the real
// migration history and a scripted provider. Each test makes its own operation and scope.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { jsonSchema, tool } from 'ai';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  reconcileCosts,
  runModelCall,
  servicesOf,
  settleOpenCalls,
} from '../fixtures/services.js';
import type { ModelCallInput } from '../../src/record/model-call.types.js';
import { ModelCallUnacknowledged } from '../../src/record/model-call.errors.js';
import {
  attemptsOf,
  callInput,
  deps,
  newScope,
  rowOf,
  ledgerOf,
  wrapped,
} from '../fixtures/call.js';
import { funded, openAgain } from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { rowsOf } from '../fixtures/rows.js';
import { field, recordingLogger } from '../fixtures/call-world.js';
import { scripted, type Step } from '../fixtures/scripted.js';

const textStore = createTextStore();

let fx: TestDatabase;
beforeAll(async () => {
  fx = await createTestDatabase();
});
afterAll(async () => {
  await fx.close();
});

const ANSWER: Step = { kind: 'answer' };

async function setup(steps: readonly Step[] = [ANSWER, ANSWER]) {
  return {
    f: await funded(fx),
    scope: newScope(),
    provider: scripted(steps),
  };
}

/** One tool to offer, which its description tells from another. */
const look = (
  description: string,
): NonNullable<ModelCallInput['request']['tools']> => ({
  look: tool({ description, inputSchema: jsonSchema({ type: 'object' }) }),
});

/**
 * Starts `calls` while another session holds what `lock` takes, and lets go only once each waits
 * for it, so none has seen what another did.
 */
async function raceAt<T>(lock: string, calls: readonly (() => Promise<T>)[]) {
  await fx.admin.query(`begin; ${lock}`);
  const settled = Promise.allSettled(calls.map((call) => call()));
  await fx.waitUntilBlocked(calls.length);
  await fx.admin.query('commit');
  return settled;
}

const costOf = async (operationId: string) => {
  const [row] = await rowsOf(
    fx,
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
    const ledger = await ledgerOf(fx, f.operationId);
    assert.deepEqual(ledger, ['reported']);

    const again = await runModelCall(deps(fx, provider.invoker), input);
    assert.deepEqual(again, first);
    assert.equal(provider.sends(), 1);
    assert.deepEqual(await attemptsOf(fx, f.operationId), settled);
    assert.deepEqual(await ledgerOf(fx, f.operationId), ledger);
    const row = await rowOf(fx, f.operationId);
    assert.equal(row?.state, 'accepted');
    assert.match(String(row.reservation_key), /^model-call\/[0-9a-f-]{36}\/1$/);
  });

  it('MEX-2 the exact input and the deadline are stored before the provider is called', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    let atSend: unknown;
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const row = await rowOf(fx, f.operationId);
        const id = String(row?.input_text_id);
        const [text] = await textStore.readTexts(fx.db, scope.id, [id]);
        atSend = { deadline: Number(row?.deadline_ms), text };
        return provider.invoker.invoke(request, ctx);
      },
    });
    await runModelCall(deps(fx, invoker), input);
    assert.partialDeepStrictEqual(atSend, {
      deadline: input.deadline.getTime(),
      text: { state: 'present', text: input.inputText },
    });
  });

  /** What one sent call was recorded with. */
  async function recordedOf(
    over: Parameters<typeof callInput>[2] = {},
    modelId?: string,
  ) {
    const f = await funded(fx);
    const provider = scripted([ANSWER], modelId);
    const input = callInput(f, newScope(), over);
    await runModelCall(deps(fx, provider.invoker), input);
    assert.equal(provider.sends(), 1);
    return (await rowOf(fx, f.operationId))?.inputs;
  }

  it('MEX-221 MEX-222 what a call is sent with is stored before the provider is called', async () => {
    const { f, scope, provider } = await setup();
    let atSend: unknown;
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        atSend = (await rowOf(fx, f.operationId))?.inputs;
        return provider.invoker.invoke(request, ctx);
      },
    });
    const input = callInput(f, scope);
    const { inputs } = await provider.invoker.prepareWire(input.request);

    await runModelCall(deps(fx, invoker), input);

    assert.equal(inputs.model, 'openai/gpt-4o-mini');
    assert.deepEqual(atSend, { instructions: { fixed: 'fixed-1' }, ...inputs });
  });

  it('MEX-222 two calls that differ in the wording, in one tool description or in the model differ in that alone', async () => {
    const { request } = callInput(await funded(fx), newScope());
    const asked = { request: { ...request, tools: look('Looks.') } };

    const first = await recordedOf(asked);
    const reworded = await recordedOf({
      ...asked,
      instructionIds: { fixed: 'fixed-2' },
    });
    const redescribed = await recordedOf({
      request: { ...request, tools: look('Looks around.') },
    });
    const remodelled = await recordedOf(asked, 'openai/gpt-4o');

    const differing = (other: unknown) =>
      ['instructions', 'model', 'tools', 'settings'].filter(
        (part) =>
          JSON.stringify(field(first, part)) !==
          JSON.stringify(field(other, part)),
      );
    assert.deepEqual(differing(reworded), ['instructions']);
    assert.deepEqual(differing(redescribed), ['tools']);
    assert.deepEqual(differing(remodelled), ['model']);
  });

  it('MEX-193 a row holds no word of the instructions, a message, a tool description, an answer or an error', async () => {
    const f = await funded(fx);
    const scope = newScope();
    const provider = scripted([{ kind: 'answer', text: 'sentinel-answer' }]);
    const { request } = callInput(f, scope);
    const inputText = 'sentinel-instructions sentinel-message';
    const over = {
      inputText,
      request: {
        ...request,
        instructions: 'sentinel-instructions',
        messages: [{ role: 'user' as const, content: 'sentinel-message' }],
        tools: look('sentinel-description'),
      },
    };
    const run = (ordinal: number) =>
      runModelCall(
        deps(fx, provider.invoker),
        callInput(f, scope, { ...over, ordinal }),
      );

    const answered = await run(1);
    // The script has no second answer: the provider fails with a text of its own.
    const failed = await run(2);

    assert.equal(answered.kind, 'accepted');
    assert.equal(failed.kind, 'failed');
    assert.equal(provider.sends(), 2);
    const rows = await rowsOf(
      fx,
      'select c::text as held, c.input_text_id from model_call c where operation_id = $1 order by ordinal',
      [f.operationId],
    );
    assert.equal(rows.length, 2);
    for (const { held } of rows) {
      assert.match(String(held), /"look"/);
      assert.doesNotMatch(String(held), /sentinel|upstream error/);
    }
    const [text] = await textStore.readTexts(fx.db, scope.id, [
      String(rows[0]?.input_text_id),
    ]);
    assert.partialDeepStrictEqual(text, { state: 'present', text: inputText });
  });

  it('MEX-225 a row without its inputs is one that did not record them; one with a part of them is refused', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    const whole = {
      instructions: { fixed: 'fixed-1' },
      model: 'm',
      tools: [],
      settings: {},
    };
    const store = (inputs: unknown) =>
      rowsOf(
        fx,
        'update model_call set inputs = $2::jsonb where operation_id = $1',
        [f.operationId, inputs === null ? null : JSON.stringify(inputs)],
      );

    await store(whole);
    await store(null);

    const { model, ...unmodelled } = whole;
    for (const partial of [
      {},
      [],
      'unrecorded',
      { model },
      unmodelled,
      { ...whole, instructions: {} },
      { ...whole, instructions: undefined },
      { ...whole, tools: undefined },
      { ...whole, tools: {} },
      { ...whole, settings: undefined },
    ]) {
      await assert.rejects(
        store(partial),
        /model_call_inputs_check/,
        JSON.stringify(partial),
      );
    }
  });

  it('MEX-60 a call whose input cannot be stored is not sent: an erased scope cancels it', async () => {
    const { f, scope, provider } = await setup();
    await fx.db.transaction(async (tx) => {
      await scope.lock(tx);
      await textStore.eraseScope(tx, scope.id);
    });
    const result = await runModelCall(
      deps(fx, provider.invoker),
      callInput(f, scope),
    );
    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.equal(provider.sends(), 0);
    assert.deepEqual(await attemptsOf(fx, f.operationId), []);
  });
});

describe('scope binding and settlement under the lock', () => {
  it('MEX-3 two concurrent first calls of one operation in different scopes leave exactly one row; the other throws', async () => {
    const { f, provider } = await setup();
    // Both hold their own scope and wait for the operation's lock (MEX-3).
    const runs = await raceAt(
      `select pg_advisory_xact_lock(hashtextextended('${f.operationId}', 1))`,
      [newScope(), newScope()].map(
        (scope) => () =>
          runModelCall(deps(fx, provider.invoker), callInput(f, scope)),
      ),
    );
    const rows = await rowsOf(
      fx,
      'select scope_id from model_call where operation_id = $1',
      [f.operationId],
    );
    assert.equal(rows.length, 1);
    const rejected = runs.filter((run) => run.status === 'rejected');
    assert.equal(rejected.length, 1);
    assert.match(String(rejected[0]?.reason), /another scope/);
  });
});

describe('dispatch', () => {
  it('MEX-10 MEX-62 a call proven unsent is released once, and a later run reserves again under the next key and sends once', async () => {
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

  it('MEX-206 a released call taken up with another input or another tool sends nothing; taken up with the recorded one it sends once', async () => {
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
    await runModelCall(deps(fx, invoker), input);
    withheld = false;
    assert.deepEqual(
      await runModelCall(deps(fx, invoker), {
        ...input,
        inputText: JSON.stringify({ instructions: 'Be long', prompt: 'hi' }),
      }),
      { kind: 'failed', reason: 'model_failure' },
    );
    assert.deepEqual(
      await runModelCall(deps(fx, invoker), {
        ...input,
        request: {
          ...input.request,
          tools: look('Looks.'),
        },
      }),
      { kind: 'failed', reason: 'model_failure' },
    );
    assert.equal(provider.sends(), 0);
    assert.equal((await attemptsOf(fx, f.operationId)).length, 1);
    const result = await runModelCall(deps(fx, invoker), input);
    assert.equal(result.kind, 'accepted');
    assert.equal(provider.sends(), 1);
  });

  it('MEX-11 no database transaction is open while the provider is called', async () => {
    const { f, scope, provider } = await setup();
    let open = -1;
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const [row] = await rowsOf(
          fx,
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
    // All three have read the call as unsent and wait to reserve for it.
    const runs = await raceAt(
      'select pg_advisory_xact_lock(714092631)',
      [1, 2, 3].map(
        () => () => runModelCall(deps(fx, provider.invoker), input),
      ),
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
});

describe('provider identity and settlement', () => {
  it('MEX-14 MEX-27 MEX-69 two different effect ids settle the reservation as an estimate and the reply is used', async () => {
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
    // Neither id is kept, the early one included, so no record is ever read (MEX-68).
    assert.deepEqual(
      await rowsOf(
        fx,
        'select effect_id, reconcile_after from usage_attempt where operation_id = $1',
        [f.operationId],
      ),
      [{ effect_id: null, reconcile_after: null }],
    );
  });

  it.each([
    { how: 'stated by the reply', cost: '0.005', basis: 'reported' },
    { how: 'worked out from the tokens', cost: null, basis: 'estimated' },
  ])(
    'MEX-13 MOD-67 MOD-69 a cost above the reservation, $how, is booked in full at once and counted once',
    async ({ cost, basis }) => {
      const logger = recordingLogger();
      const f = await funded(fx, { cap: 2_000n, allowance: 3_000n });
      const provider = scripted([{ kind: 'answer', cost }, ANSWER]);
      // 4 input and 3 output tokens at these prices are 5,000 micro-USD, as the stated cost is.
      const input = callInput(f, newScope(), {
        prices: {
          inputMicrousdPerMillionTokens: '500000000',
          outputMicrousdPerMillionTokens: '1000000000',
        },
      });
      const result = await runModelCall(
        { ...deps(fx, provider.invoker), logger },
        input,
      );
      assert.equal(result.kind, 'accepted');
      assert.deepEqual(await costOf(f.operationId), { basis, cost: '5000' });
      assert.match(JSON.stringify(logger.warn.mock.calls), /overrun/);

      // Both are refused before any correction, so the first booking is what counts.
      const next = await runModelCall(deps(fx, provider.invoker), {
        ...input,
        ordinal: 2,
      });
      assert.deepEqual(next, { kind: 'failed', reason: 'work_limit' });
      assert.equal(provider.sends(), 1);
      assert.deepEqual(await openAgain(fx, f.operationId), {
        kind: 'refused',
        code: 'account_limit_exceeded',
      });

      // The supplier's record of the same cost changes nothing that is counted.
      await reconcileCosts(
        {
          db: fx.db,
          suppliers: [
            {
              supplier: 'openrouter',
              resolveCharge: ({ effectId }) =>
                Promise.resolve(
                  effectId === provider.effectIds()[0]
                    ? { kind: 'cost', costUsd: '0.005' }
                    : { kind: 'unavailable', code: 'no_cost' },
                ),
            },
          ],
        },
        { rows: 100, budgetMs: 30_000 },
        new AbortController().signal,
      );
      assert.deepEqual(
        await rowsOf(
          fx,
          `select settled_microusd::text as settled, reserved_microusd::text as reserved
             from usage_allocation where operation_id = $1`,
          [f.operationId],
        ),
        [{ settled: '5000', reserved: '0' }],
      );
    },
  );

  it('MEX-15 MEX-25 MEX-72 a scope erased during the send still settles, and the proposals come back unused', async () => {
    const tools: Step = {
      kind: 'tools',
      calls: [{ name: 'echo', input: { text: 'x' } }],
    };
    const { f, scope, provider } = await setup([tools]);
    const invoker = wrapped(provider.invoker, {
      invoke: async (request, ctx) => {
        const outcome = await provider.invoker.invoke(request, ctx);
        await fx.db.transaction(async (tx) => {
          await scope.lock(tx);
          await textStore.eraseScope(tx, scope.id);
        });
        return outcome;
      },
    });
    const input = callInput(f, scope);
    const result = await runModelCall(deps(fx, invoker), {
      ...input,
      request: {
        ...input.request,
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

  it('MEX-25 MEX-77 a replay of an accepted call whose scope was later erased is held; the row and Usage records stay', async () => {
    const { f, scope, provider } = await setup();
    const input = callInput(f, scope);
    assert.equal(
      (await runModelCall(deps(fx, provider.invoker), input)).kind,
      'accepted',
    );
    await fx.db.transaction(async (tx) => {
      await scope.lock(tx);
      await textStore.eraseScope(tx, scope.id);
    });
    assert.deepEqual(await runModelCall(deps(fx, provider.invoker), input), {
      kind: 'held',
    });
    assert.equal(provider.sends(), 1);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'accepted');
    assert.equal((await attemptsOf(fx, f.operationId))[0]?.state, 'settled');
  });
});

describe('recovery', () => {
  it('MEX-18 MEX-111 a call whose process died mid-call is freed by the next recovery pass', async () => {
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
    await settleOpenCalls(fx.db, open);
    assert.equal((await rowOf(fx, f.operationId))?.state, 'settled');
    assert.deepEqual(await costOf(f.operationId), {
      basis: 'estimated',
      cost: '1000',
    });
  });
});

describe('what the calls of an operation came to', () => {
  it('MEX-224 each call is given in its order, one that was refused at its reservation and one that was settled from the record included, and no text', async () => {
    const f = await funded(fx, { maxAttempts: 3 });
    const scope = newScope();
    const provider = scripted([
      { kind: 'answer', text: 'SENTINEL-answer' },
      { kind: 'lost_response' },
    ]);
    const died = wrapped(provider.invoker, {
      invoke: (_request, ctx) => {
        ctx.consume(new Uint8Array());
        return Promise.reject(new Error('the process died'));
      },
    });
    const run = (ordinal: number, invoker = provider.invoker) =>
      runModelCall(
        deps(fx, invoker),
        callInput(f, scope, { ordinal, inputText: 'SENTINEL-input' }),
      );
    // Recorded before the first, so that the order is not that of the recording.
    await assert.rejects(run(3, died), /the process died/);
    await settleOpenCalls(fx.db, { ...f, scope });
    await run(1);
    await run(2);
    const refused = await run(4);
    assert.deepEqual(refused, { kind: 'failed', reason: 'work_limit' });

    const calls = await servicesOf(fx).calls.listCalls(f.operationId);

    const attempts = await rowsOf(
      fx,
      'select id from usage_attempt where operation_id = $1 order by created_at',
      [f.operationId],
    );
    const [third, first, second] = attempts.map(({ id }) => id);
    assert.deepEqual(
      calls.map(
        ({ recordedAt: _recordedAt, inputs: _inputs, ...call }) => call,
      ),
      [
        {
          ordinal: 1,
          state: 'accepted',
          try: 1,
          usageAttemptId: first,
          tokens: { input: 4, output: 3 },
          stopReason: 'stop',
          settledFromRecord: false,
        },
        {
          ordinal: 2,
          state: 'settled',
          try: 1,
          usageAttemptId: second,
          tokens: {},
          settledFromRecord: false,
        },
        {
          ordinal: 3,
          state: 'settled',
          try: 1,
          usageAttemptId: third,
          tokens: {},
          settledFromRecord: true,
        },
        {
          ordinal: 4,
          state: 'recorded',
          try: 1,
          usageAttemptId: null,
          tokens: {},
          settledFromRecord: false,
        },
      ],
    );
    for (const { recordedAt } of calls) {
      assert.ok(Math.abs(Date.parse(recordedAt) - Date.now()) < 60_000);
    }
    assert.doesNotMatch(JSON.stringify(calls), /SENTINEL/);
    // MEX-221, MEX-222: as the row keeps it, and none where it keeps nothing.
    const kept = await rowsOf(
      fx,
      'select inputs from model_call where operation_id = $1 order by ordinal',
      [f.operationId],
    );
    assert.deepEqual(
      calls.map(({ inputs }) => inputs),
      kept.map(({ inputs }) => inputs),
    );
    await rowsOf(
      fx,
      'update model_call set inputs = null where operation_id = $1 and ordinal = 4',
      [f.operationId],
    );
    const [, , , bare] = await servicesOf(fx).calls.listCalls(f.operationId);
    assert.ok(bare !== undefined && !('inputs' in bare));
    assert.deepEqual(
      await servicesOf(fx).calls.listCalls(crypto.randomUUID()),
      [],
    );
  });

  it('MEX-224 a call that was released unsent and made again is given with its second try', async () => {
    const { f, scope, provider } = await setup();
    const unsent = wrapped(provider.invoker, {
      invoke: (request, ctx) =>
        provider.invoker.invoke(request, { ...ctx, consume: () => false }),
    });
    await runModelCall(deps(fx, unsent), callInput(f, scope));
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));

    const [call] = await servicesOf(fx).calls.listCalls(f.operationId);

    assert.deepEqual([call?.state, call?.try], ['accepted', 2]);
  });
});

describe('owned data', () => {
  it('MEX-23 MEX-179 MEX-180 MEX-181 the row is unique by operation and ordinal and by reservation key, its states are closed and its texts belong to its scope', async () => {
    const { f, scope, provider } = await setup();
    await runModelCall(deps(fx, provider.invoker), callInput(f, scope));
    const row = await rowOf(fx, f.operationId);
    const copy = (over: Record<string, unknown>) =>
      rowsOf(
        fx,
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
    await rowsOf(fx, 'insert into text_scope (id) values ($1)', [stranger]);
    await assert.rejects(copy({ scope: stranger }), { code: '23503' });
    await assert.rejects(copy({ ordinal: 0 }), { code: '23514' });
  });
});
