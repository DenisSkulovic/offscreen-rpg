import { and, eq, isNull } from 'drizzle-orm';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { Db } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import { scopeErased } from '@offscreen/text-versioning/store';
import { putText, readTexts, prepareText } from '../text.js';
import { storyToolCall } from '../db/tables/records.js';
import { recordedToolCall } from './tool-calls.js';

const { stories } = createStoryTransactionServices();

type CallRow = NonNullable<Awaited<ReturnType<typeof recordedToolCall>>>;

/** What a stored result holds: only a success or a refusal the model sees is kept. */
interface StoredOutcome {
  kind: 'ok' | 'recoverable';
  output: Extract<ToolOutcome, { kind: 'ok' }>['output'];
  code: string;
  detail?: string;
}

const isStoredOutcome = (value: unknown): value is StoredOutcome =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  (value.kind === 'ok' || value.kind === 'recoverable');

const SYNTHESIZED: ToolOutcome = { kind: 'ok', output: 'done' };

/** The recorded answer of a call that has a row. */
export async function answerOf(
  db: Db,
  storyId: string,
  row: CallRow,
): Promise<ToolOutcome> {
  if (row.state === 'unknown') {
    return { kind: 'unknown', recoveryRef: row.effectKey };
  }
  const kept = await storedOutcome(db, storyId, row.resultTextId);
  // SP-57: a refused write is recorded as not invoked, and its refusal is what was answered.
  if (kept?.kind === 'recoverable') {
    const { code, detail } = kept;
    return {
      kind: 'recoverable',
      code,
      ...(detail === undefined ? {} : { detail }),
    };
  }
  if (row.state === 'not_invoked') {
    return { kind: 'cancelled', effect: 'none' };
  }
  return kept === undefined ? SYNTHESIZED : { kind: 'ok', output: kept.output };
}

async function storedOutcome(
  db: Db,
  storyId: string,
  textId: string | null,
): Promise<StoredOutcome | undefined> {
  if (textId === null) {
    return undefined;
  }
  const stored = (await readTexts(db, storyId, [textId])).get(textId);
  if (stored?.state !== 'present') {
    return undefined;
  }
  const kept: unknown = JSON.parse(stored.text);
  return isStoredOutcome(kept) ? kept : undefined;
}

/**
 * Stores the call's row and result; a row a write's own transaction made only gains its result.
 * Returns true when the story is erased: the row is kept without its result text (SP-204).
 */
export async function recordCall(
  db: Db,
  scope: { storyId: string; attemptId: string },
  call: ToolInvocation,
  result: {
    state: 'applied' | 'not_invoked' | 'unknown';
    inputDigest: string;
    outcome: ToolOutcome | undefined;
  },
): Promise<boolean> {
  const { storyId, attemptId } = scope;
  const { state, inputDigest, outcome } = result;
  const prepared =
    outcome === undefined
      ? undefined
      : await prepareText(JSON.stringify(outcome));
  return db.transaction(async (tx) => {
    await stories.lockRoot(tx, storyId);
    const erased = await scopeErased(tx, storyId);
    const resultTextId =
      prepared === undefined || erased
        ? null
        : await putText(tx, storyId, prepared);
    await tx
      .insert(storyToolCall)
      .values({
        storyId,
        attemptId,
        effectKey: call.effectKey,
        tool: call.toolName,
        inputDigest,
        state,
        resultTextId,
      })
      .onConflictDoNothing();
    if (resultTextId !== null) {
      await tx
        .update(storyToolCall)
        .set({ resultTextId })
        .where(
          and(
            eq(storyToolCall.attemptId, attemptId),
            eq(storyToolCall.effectKey, call.effectKey),
            isNull(storyToolCall.resultTextId),
          ),
        );
    }
    return erased;
  });
}

/** A commit whose acknowledgement was lost left its row: that is a success, not an unknown. */
export async function settleUnknown(
  db: Db,
  scope: { storyId: string; attemptId: string },
  call: ToolInvocation,
  lost: { outcome: ToolOutcome; inputDigest: string },
): Promise<ToolOutcome> {
  const row = await recordedToolCall(db, scope.attemptId, call.effectKey);
  if (row !== undefined) {
    return answerOf(db, scope.storyId, row);
  }
  await recordCall(db, scope, call, {
    state: 'unknown',
    inputDigest: lost.inputDigest,
    outcome: undefined,
  });
  return lost.outcome;
}
