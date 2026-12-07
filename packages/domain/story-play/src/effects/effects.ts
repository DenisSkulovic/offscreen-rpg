import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import { EffectHeldError } from '../working/receipts.js';

/** One observation a provider call reports to its invocation (settled by the binding). */
export type Observation =
  | { readonly kind: 'known-applied' }
  | { readonly kind: 'known-no-effect'; readonly reason: string };

export interface Invocation {
  readonly effectKey: string;
  /** SHA-256 of the tool and its raw input. */
  readonly intentSha256: string;
  readonly toolName: string;
  readonly toolVersion: string;
  /** SHA-256 of the effective input; defaults to the intent digest. */
  readonly effectiveInputSha256?: string;
  readonly observe: (observation: Observation) => void;
}

export interface ServedObservation {
  readonly scope: string;
  readonly document_id: string;
  readonly revision: number;
  readonly range?: { readonly from: number; readonly to: number };
}

/** One body a file provider disclosed to a read tool: its exact identity and revision. */
export interface Disclosure {
  readonly observation: ServedObservation;
  /** The Story Play content digest of the body; absent for a collection body. */
  readonly source?: string;
}

export type EffectStatus = 'ok' | 'recoverable' | 'denied' | 'failed';

/**
 * Writes the effect row inside the caller's transaction, after the attempt row lock (the
 * ordinal is allocated under it, so allocation order is visibility order). An effect row
 * reserved earlier by the durable step path is completed; served observations accumulate.
 */
export async function recordEffect(
  tx: Tx,
  input: {
    readonly attemptId: string;
    readonly invocation: Invocation;
    readonly status: EffectStatus;
    readonly receiptRef?: string;
    readonly resultDigest?: string;
    readonly served?: readonly ServedObservation[];
  },
): Promise<void> {
  const { invocation: inv } = input;
  const served =
    input.served === undefined ? null : JSON.stringify(input.served);
  await tx.execute(sql`
    insert into story_play_tool_effect
      (attempt_id, effect_key, ordinal, tool_name, tool_version, input_digest,
       effective_input_digest, status, receipt_ref, served_observations, result_digest)
    select ${input.attemptId}, ${inv.effectKey}, coalesce(max(ordinal), 0) + 1, ${inv.toolName},
           ${inv.toolVersion}, ${inv.intentSha256}, ${inv.effectiveInputSha256 ?? inv.intentSha256},
           ${input.status}, ${input.receiptRef ?? null}, ${served}::jsonb, ${input.resultDigest ?? null}
    from story_play_tool_effect where attempt_id = ${input.attemptId}
    on conflict (attempt_id, effect_key) do update
    set status = excluded.status,
        receipt_ref = coalesce(excluded.receipt_ref, story_play_tool_effect.receipt_ref),
        result_digest = coalesce(excluded.result_digest, story_play_tool_effect.result_digest),
        served_observations = case
          when excluded.served_observations is null then story_play_tool_effect.served_observations
          else coalesce(story_play_tool_effect.served_observations, '[]'::jsonb) || excluded.served_observations end,
        updated_at = now()`);
}

interface EffectRow extends Record<string, unknown> {
  readonly tool_name: string;
  readonly input_digest: string;
  readonly status: string;
  readonly receipt_ref: string | null;
}

/** The row of one effect key. Read under the attempt row lock. */
async function effectRow(
  tx: Tx,
  attemptId: string,
  effectKey: string,
): Promise<EffectRow | undefined> {
  const { rows } = await tx.execute<EffectRow>(sql`
    select tool_name, input_digest, status, receipt_ref from story_play_tool_effect
    where attempt_id = ${attemptId} and effect_key = ${effectKey}`);
  return rows[0];
}

const sameCall = (row: EffectRow, invocation: Invocation): boolean =>
  row.tool_name === invocation.toolName &&
  row.input_digest === invocation.intentSha256;

/** Reserved or invoked by the durable step, or refused as retryable. Every other status is final. */
const UNSETTLED = new Set(['reserved', 'invoked', 'recoverable']);

/**
 * Whether a read may still write this effect key: it is unused, or it holds the same call
 * with no final outcome. A successful read is final, so its result never changes.
 */
export async function readMaySettle(
  tx: Tx,
  attemptId: string,
  invocation: Invocation,
): Promise<boolean> {
  const row = await effectRow(tx, attemptId, invocation.effectKey);
  return (
    row === undefined ||
    (sameCall(row, invocation) && UNSETTLED.has(row.status))
  );
}

/** A mutation never takes over the effect key of another tool or intent. */
export async function requireOwnEffectKey(
  tx: Tx,
  attemptId: string,
  invocation: Invocation,
): Promise<void> {
  const row = await effectRow(tx, attemptId, invocation.effectKey);
  if (row !== undefined && !sameCall(row, invocation)) {
    throw new EffectHeldError(invocation.effectKey);
  }
}

/**
 * The receiptless outcome of a mutation call that applied nothing. A receipted row, or the
 * row of another call, stands. A caller that lost authority writes nothing.
 */
export async function recordRefusedMutation(
  owner: {
    readonly db: Db;
    readonly storyId: string;
    readonly fence: Fence;
  },
  invocation: Invocation,
  status: 'recoverable' | 'failed',
): Promise<void> {
  try {
    await owner.db.transaction(async (tx) => {
      await lockContentScopeShared(tx, owner.storyId);
      const { attemptId } = await owner.fence(tx);
      const row = await effectRow(tx, attemptId, invocation.effectKey);
      if (
        row !== undefined &&
        (row.receipt_ref !== null || !sameCall(row, invocation))
      ) {
        return;
      }
      await recordEffect(tx, { attemptId, invocation, status });
    });
  } catch (error) {
    if (!(error instanceof AuthorityDenied)) {
      throw error;
    }
  }
}
