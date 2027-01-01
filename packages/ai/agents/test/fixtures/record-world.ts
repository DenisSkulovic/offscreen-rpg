// The record of tool calls on a real PostgreSQL, with a consumer of the test's own: its scopes are
// plain ids, its lock of a scope is an advisory lock, and who is told is noted.
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import { createTextStore } from '@offscreen/text-versioning/store';
import type {
  ToolInvocation,
  ToolOutcome,
} from '../../src/ports/ports.types.js';
import {
  createToolCallRuns,
  createTurnRecords,
} from '../../src/public/persistence.index.js';
import type {
  InvocationResult,
  LocalToolBinding,
} from '../../src/tools/invocation.types.js';

type TurnRef = Parameters<ReturnType<typeof createTurnRecords>['open']>[1];

// The lock serializes all that is recorded in one scope until the transaction ends.
const lock = async (tx: Tx, scopeId: string) => {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${scopeId}, 0))`,
  );
};

/** One call of a turn; every case has turns of its own, so the effect key can be the same. */
export const invocation = (toolName = 'write_file'): ToolInvocation => ({
  ordinal: 1,
  effectKey: 'k',
  toolName,
  toolCallId: 'c1',
  input: {},
});

export const tool = (
  kind: LocalToolBinding['kind'],
  invoke: LocalToolBinding['invoke'],
): LocalToolBinding => ({
  name: 'write_file',
  kind,
  definition: { inputSchema: z.object({}) },
  invoke,
});

export const answered = (output: string): InvocationResult => ({
  outcome: { kind: 'ok', output },
  disposition: { kind: 'known-no-effect' },
});

export const applied = (output: string): InvocationResult => ({
  outcome: { kind: 'ok', output },
  disposition: { kind: 'known-applied', receiptRef: 'k' },
});

export const refused: InvocationResult = {
  outcome: { kind: 'recoverable', code: 'file-exists' },
  disposition: { kind: 'known-no-effect' },
};

export async function recordWorld() {
  const database = await createTestDatabase();
  const { db } = database;
  const texts = createTextStore();
  const records = createTurnRecords(db);
  const told: string[] = [];
  const service = (
    callRecorded = async (scopeId: string) => {
      told.push(scopeId);
      await Promise.resolve();
    },
  ) => createToolCallRuns({ db, texts, scopes: { lock, callRecorded } });

  /** An open turn of a scope of its own. */
  async function openTurn(): Promise<TurnRef> {
    const turn = { scopeId: randomUUID(), turnId: randomUUID() };
    await db.transaction((tx) => records.open(tx, turn));
    return turn;
  }

  /**
   * One copy of a call, with a service of its own as another process has: it answers from the record
   * where there is one, else it runs `binding`.
   */
  async function run(
    turn: TurnRef,
    binding: LocalToolBinding,
    call = invocation(),
  ): Promise<ToolOutcome> {
    const runs = service();
    const { outcome } = await runs.answer(turn, call, {
      recorded: await runs.find(turn, call.effectKey),
      binding,
      signal: new AbortController().signal,
      withdrawn: false,
    });
    return outcome;
  }

  /** Holds the scope's lock; `finish` runs `action` under it, then commits. */
  async function holdScope(scopeId: string) {
    let release: (action: (tx: Tx) => Promise<void>) => void = () => undefined;
    const next = new Promise<(tx: Tx) => Promise<void>>((resolve) => {
      release = resolve;
    });
    let taken: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const done = db.transaction(async (tx) => {
      await lock(tx, scopeId);
      taken();
      const action = await next;
      await action(tx);
    });
    // A lock that cannot be taken fails the case here, not at its end.
    await Promise.race([locked, done]);
    return {
      finish(action: (tx: Tx) => Promise<void> = () => Promise.resolve()) {
        release(action);
        return done;
      },
    };
  }

  /** How many of a scope's texts can still be read. */
  async function liveTexts(scopeId: string): Promise<number> {
    const { rowCount } = await database.admin.query(
      'SELECT 1 FROM stored_text WHERE scope_id = $1 AND erased_at IS NULL',
      [scopeId],
    );
    return rowCount ?? 0;
  }

  /** Stamps the calls as a machine would whose clock steps back a second between each and the next. */
  async function stepClockBack(turn: TurnRef, effectKeys: readonly string[]) {
    await database.admin.query(
      `UPDATE agent_tool_call SET created_at = timestamptz '2026-06-01 12:00:00Z'
          - array_position($2::text[], effect_key) * interval '1 second'
        WHERE turn_id = $1`,
      [turn.turnId, effectKeys],
    );
  }

  /** The calls of many other turns, so that PostgreSQL chooses the index by itself. */
  async function seedOtherTurns(): Promise<void> {
    await database.admin.query(
      `WITH turns AS (
          INSERT INTO agent_turn (id, scope_id)
          SELECT gen_random_uuid(), gen_random_uuid() FROM generate_series(1, 500)
          RETURNING id, scope_id
        )
        INSERT INTO agent_tool_call (scope_id, turn_id, effect_key, tool, input_digest, state)
        SELECT scope_id, id, 'e' || n, 'write_file', repeat('0', 64), 'not_invoked'
        FROM turns, generate_series(1, 20) AS n`,
    );
    await database.admin.query('ANALYZE agent_tool_call');
  }

  return {
    db,
    close: database.close,
    planQueries: database.planQueries.bind(database),
    seedOtherTurns,
    waitUntilBlocked: (sessions?: number) =>
      database.waitUntilBlocked(sessions),
    texts,
    records,
    told,
    lock,
    service,
    openTurn,
    run,
    holdScope,
    liveTexts,
    stepClockBack,
  };
}
