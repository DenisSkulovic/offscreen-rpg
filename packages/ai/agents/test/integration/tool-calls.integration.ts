// Specification: what only PostgreSQL can show of the record of tool calls (AGT-165 to AGT-177, AGT-201), for
// a consumer of the test's own. Copies of a call wait for their scope's lock, which a session of its
// own holds, so both have run the tool before either records it; the wait is observed, never slept.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, it } from 'vitest';
import { agentToolCall, agentTurn } from '../../src/db/tables/index.js';
import { createToolCallRuns } from '../../src/public/persistence.index.js';
import {
  answered,
  applied,
  invocation,
  recordWorld,
  refused,
  tool,
} from '../fixtures/record-world.js';

let w: Awaited<ReturnType<typeof recordWorld>>;
beforeAll(async () => {
  w = await recordWorld();
});
afterAll(async () => {
  await w.close();
});

/** A scope's calls as a consumer reads them, in the order they were recorded in. */
const recorded = (scopeId: string) =>
  w.db
    .select()
    .from(agentToolCall)
    .where(eq(agentToolCall.scopeId, scopeId))
    .orderBy(asc(agentToolCall.sequence));

const states = async (scopeId: string) =>
  (await recorded(scopeId)).map(({ effectKey, state }) => [effectKey, state]);

const turnsOf = (scopeId: string) =>
  w.db.select().from(agentTurn).where(eq(agentTurn.scopeId, scopeId));

const refusedBy = (constraint: string) => (error: unknown) =>
  error instanceof Error &&
  Reflect.get(Object(error.cause), 'constraint') === constraint;

const write = {
  effectKey: 'k',
  tool: 'write_file',
  inputDigest: '0'.repeat(64),
};

it('AGT-165 a turn and a change committed elsewhere are recorded in the caller’s transaction, and rolled back with it', async () => {
  const turn = { scopeId: randomUUID(), turnId: randomUUID() };
  await assert.rejects(
    w.db.transaction(async (tx) => {
      await w.records.open(tx, turn);
      await w.records.recordApplied(tx, turn, write);
      throw new Error('the change was not made');
    }),
    /the change was not made/,
  );
  assert.deepEqual(await turnsOf(turn.scopeId), []);
  assert.deepEqual(await recorded(turn.scopeId), []);
});

it('AGT-166 the same effect key in another turn is another call, which runs', async () => {
  const one = await w.openTurn();
  const other = await w.openTurn();
  await w.run(
    one,
    tool('read', () => Promise.resolve(answered('one'))),
  );
  const live = tool('read', () => Promise.resolve(answered('other')));
  assert.deepEqual(await w.run(other, live), { kind: 'ok', output: 'other' });
});

it('AGT-167 two copies that change nothing are both answered with the result recorded first', async () => {
  const turn = await w.openTurn();
  const held = await w.holdScope(turn.scopeId);
  const first = w.run(
    turn,
    tool('read', () => Promise.resolve(answered('first'))),
  );
  await w.waitUntilBlocked();
  const second = w.run(
    turn,
    tool('read', () => Promise.resolve(answered('second'))),
  );
  await w.waitUntilBlocked(2);
  await held.finish();

  assert.deepEqual(await Promise.all([first, second]), [
    { kind: 'ok', output: 'first' },
    { kind: 'ok', output: 'first' },
  ]);
});

it('AGT-167 AGT-168 a copy refused between the other’s commit and its answer answers a plain success, and the committed answer is kept', async () => {
  const turn = await w.openTurn();
  const writing = tool('write', async () => {
    await w.db.transaction(async (tx) => {
      await w.lock(tx, turn.scopeId);
      await w.records.recordApplied(tx, turn, write);
    });
    return applied('written');
  });
  // The commit waits first and the refused copy behind it, so that one records between the commit
  // and the committed copy's own record.
  const held = await w.holdScope(turn.scopeId);
  const written = w.run(turn, writing);
  await w.waitUntilBlocked();
  const late = w.run(
    turn,
    tool('write', () => Promise.resolve(refused)),
  );
  await w.waitUntilBlocked(2);
  await held.finish();

  assert.deepEqual(await late, { kind: 'ok', output: 'done' });
  assert.deepEqual(await written, { kind: 'ok', output: 'written' });
  const replay = tool('write', () => Promise.resolve(answered('never run')));
  assert.deepEqual(await w.run(turn, replay), {
    kind: 'ok',
    output: 'written',
  });
});

it('AGT-167 a committed copy that records after a refused one puts its result on the record', async () => {
  const turn = await w.openTurn();
  const runs = w.service();
  await w.run(
    turn,
    tool('write', () => Promise.resolve(refused)),
  );
  // As a copy whose commit made no record of its own.
  const late = await runs.record(turn, invocation(), {
    kind: 'write',
    result: applied('sealed'),
  });

  assert.deepEqual(late.outcome, { kind: 'ok', output: 'sealed' });
  const replay = tool('write', () => Promise.resolve(answered('never run')));
  assert.deepEqual(await w.run(turn, replay), {
    kind: 'ok',
    output: 'sealed',
  });
});

it('AGT-169 a read recorded without a result is run again, and the result it then has is kept', async () => {
  const turn = await w.openTurn();
  const failing = tool('read', () =>
    Promise.resolve({
      outcome: { kind: 'failed', code: 'gone', effect: 'none' },
      disposition: { kind: 'known-no-effect' },
    }),
  );
  await w.run(turn, failing);
  const live = tool('read', () => Promise.resolve(answered('file text')));
  assert.deepEqual(await w.run(turn, live), {
    kind: 'ok',
    output: 'file text',
  });
  const replay = tool('read', () => Promise.resolve(answered('never run')));
  assert.deepEqual(await w.run(turn, replay), {
    kind: 'ok',
    output: 'file text',
  });
});

it('AGT-173 a call whose scope is erased while it waits to be recorded keeps its row without a text, and gets no result', async () => {
  const turn = await w.openTurn();
  const held = await w.holdScope(turn.scopeId);
  const answer = w.run(
    turn,
    tool('write', () => Promise.resolve(applied('late words'))),
  );
  await w.waitUntilBlocked();
  await held.finish((tx) => w.texts.eraseScope(tx, turn.scopeId));

  assert.deepEqual(await answer, { kind: 'cancelled', effect: 'applied' });
  const [row] = await recorded(turn.scopeId);
  assert.deepEqual(
    [row?.state, row?.resultTextId, await w.liveTexts(turn.scopeId)],
    ['applied', null, 0],
  );
});

it('AGT-174 the consumer is told of a call once, when its record can be read', async () => {
  const turn = await w.openTurn();
  const seen: unknown[] = [];
  const runs = w.service(async (scopeId) => {
    seen.push(await states(scopeId));
  });
  await runs.record(turn, invocation(), {
    kind: 'write',
    result: applied('written'),
  });
  assert.deepEqual(seen, [[['k', 'applied']]]);
});

it('AGT-174 a call whose record the database refuses leaves no result text either', async () => {
  const turn = await w.openTurn();
  const runs = w.service();
  // The result text is stored first; the row's own check then refuses the name.
  await assert.rejects(
    runs.record(turn, invocation('x'.repeat(65)), {
      kind: 'write',
      result: applied('written'),
    }),
    refusedBy('agent_tool_call_tool_check'),
  );
  assert.equal(await w.liveTexts(turn.scopeId), 0);
});

it('AGT-175 calls that never ran are recorded once each, and a call that is recorded already stays as it is', async () => {
  const turn = await w.openTurn();
  await w.db.transaction((tx) => w.records.recordApplied(tx, turn, write));
  const unrun = [
    { effectKey: 'k', tool: 'write_file' },
    { effectKey: 'unrun', tool: 'unknown' },
  ];
  await w.records.recordNeverRun(turn, unrun);
  await w.records.recordNeverRun(turn, unrun);
  assert.deepEqual(await states(turn.scopeId), [
    ['k', 'applied'],
    ['unrun', 'not_invoked'],
  ]);
});

it('AGT-176 calls keep the order they were recorded in when the clock stepped back between them', async () => {
  const turn = await w.openTurn();
  for (const effectKey of ['first', 'second', 'third']) {
    await w.records.recordNeverRun(turn, [{ effectKey, tool: 'write_file' }]);
  }
  await w.stepClockBack(turn, ['first', 'second', 'third']);
  assert.deepEqual(
    (await recorded(turn.scopeId)).map(({ effectKey }) => effectKey),
    ['first', 'second', 'third'],
  );
});

it('AGT-177 a call that names a turn or a result text of another scope is refused by the database', async () => {
  const mine = await w.openTurn();
  const theirs = await w.openTurn();
  const theirText = await w.texts.prepareText('their words');
  const resultTextId = await w.db.transaction((tx) =>
    w.texts.putText(tx, theirs.scopeId, theirText),
  );
  const foreignTurn = { scopeId: mine.scopeId, turnId: theirs.turnId };
  await assert.rejects(
    w.records.recordNeverRun(foreignTurn, [write]),
    refusedBy('agent_tool_call_scope_id_turn_id_fkey'),
  );
  await assert.rejects(
    w.db.insert(agentToolCall).values({
      ...write,
      ...mine,
      state: 'applied',
      resultTextId,
    }),
    refusedBy('agent_tool_call_scope_id_result_text_id_fkey'),
  );
});

const withoutTimes = (calls: readonly { readonly recordedAt: string }[]) =>
  calls.map(({ recordedAt: _recordedAt, ...call }) => call);

it('AGT-201 the calls of a turn are read in the order they were recorded, with what each came to, and never a result', async () => {
  const turn = await w.openTurn();
  const call = (effectKey: string) => ({ ...invocation(), effectKey });
  await w.run(
    turn,
    tool('write', () => Promise.resolve(applied('SENTINEL-applied é'))),
    call('e2'),
  );
  await w.run(
    turn,
    tool('write', () =>
      Promise.resolve({
        outcome: {
          kind: 'recoverable',
          code: 'file-exists',
          detail: 'SENTINEL-refused',
        },
        disposition: { kind: 'known-no-effect' },
      }),
    ),
    call('e10'),
  );
  await w.records.recordNeverRun(turn, [
    { effectKey: 'e1', tool: 'write_file', input: 'SENTINEL-never-run' },
  ]);

  const read = await w.service().listCalls(turn);

  assert.deepEqual(withoutTimes(read), [
    {
      effectKey: 'e2',
      tool: 'write_file',
      state: 'applied',
      outcome: 'ok',
      resultSize: 44,
    },
    {
      effectKey: 'e10',
      tool: 'write_file',
      state: 'not_invoked',
      outcome: 'recoverable',
      code: 'file-exists',
      resultSize: 71,
    },
    { effectKey: 'e1', tool: 'write_file', state: 'not_invoked' },
  ]);
  for (const { recordedAt } of read) {
    assert.ok(Math.abs(Date.parse(recordedAt) - Date.now()) < 60_000);
  }
  assert.doesNotMatch(JSON.stringify(read), /SENTINEL/);
  assert.deepEqual(
    await w.service().listCalls({ ...turn, scopeId: randomUUID() }),
    [],
  );
});

it('AGT-201 a call whose result was erased is read with its state alone, never as a success', async () => {
  const turn = await w.openTurn();
  await w.run(
    turn,
    tool('write', () => Promise.resolve(applied('SENTINEL-erased'))),
  );
  await w.db.transaction((tx) => w.texts.eraseScope(tx, turn.scopeId));

  assert.deepEqual(withoutTimes(await w.service().listCalls(turn)), [
    { effectKey: 'k', tool: 'write_file', state: 'applied' },
  ]);
});

it('AGT-201 the calls of a turn are found by the primary key among many', async () => {
  await w.seedOtherTurns();
  const turn = await w.openTurn();
  await w.records.recordNeverRun(turn, [
    { effectKey: 'e1', tool: 'write_file' },
    { effectKey: 'e2', tool: 'write_file' },
  ]);

  const { plans } = await w.planQueries((db) =>
    createToolCallRuns({
      db,
      texts: w.texts,
      scopes: { lock: w.lock, callRecorded: () => Promise.resolve() },
    }).listCalls(turn),
  );

  const [plan] = plans.filter(({ statement }) =>
    statement.includes('"agent_tool_call"'),
  );
  assert.deepEqual(
    plan?.reads,
    [{ table: 'agent_tool_call', index: 'agent_tool_call_pkey', rows: 2 }],
    plan?.text,
  );
  assert.ok(plan.pages < 20, plan.text);
});
