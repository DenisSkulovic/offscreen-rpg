import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';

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

/**
 * Whether this call already committed a result that a later refusal must not overwrite: any
 * success for a read, a receipted mutation for a write. Read under the attempt row lock.
 */
export async function hasCommittedEffect(
  tx: Tx,
  attemptId: string,
  effectKey: string,
  kind: 'read' | 'write',
): Promise<boolean> {
  const committed =
    kind === 'read' ? sql`status = 'ok'` : sql`receipt_ref is not null`;
  const { rows } = await tx.execute(sql`
    select 1 from story_play_tool_effect
    where attempt_id = ${attemptId} and effect_key = ${effectKey} and ${committed}`);
  return rows.length > 0;
}
