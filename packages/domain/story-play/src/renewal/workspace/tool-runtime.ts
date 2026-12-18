import { createHash } from 'node:crypto';
import { eq, and, isNull } from 'drizzle-orm';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { Db } from '@offscreen/db';
import { lockStoryRoot } from '@offscreen/stories';
import { prepareText, putText } from '../content/write.js';
import { readTexts } from '../content/read.js';
import { storyToolCall } from '../db/tables/records.js';
import { recordedToolCall } from './tool-calls.js';

export interface ToolRuntimeOptions {
  readonly db: Db;
  readonly storyId: string;
  /** The attempt, which is also the Agents turn id the effect keys are built from (SP-57). */
  readonly attemptId: string;
  readonly bindings: readonly LocalToolBinding[];
  readonly signal: AbortSignal;
}

/** What a stored result holds: only a success or a refusal the model sees is kept. */
interface StoredOutcome {
  kind: 'ok' | 'recoverable';
  output: Extract<ToolOutcome, { kind: 'ok' }>['output'];
  code: string;
}

const isStoredOutcome = (value: unknown): value is StoredOutcome =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  (value.kind === 'ok' || value.kind === 'recoverable');

const SYNTHESIZED: ToolOutcome = { kind: 'ok', output: 'done' };

const digestOf = (tool: string, input: unknown): string =>
  createHash('sha256').update(JSON.stringify({ tool, input })).digest('hex');

/**
 * The tool runtime of one attempt (SP-57): a call is identified by its effect key. A redelivered
 * call answers its recorded result and never runs again; a write whose commit is recorded but
 * whose result was not stored answers a success; a call whose acknowledgement was lost stays
 * `unknown` until recovery reads its row. Every call, reads included, ends with a row.
 */
export function createToolRuntime(options: ToolRuntimeOptions) {
  const { db, storyId, attemptId, signal } = options;
  const byName = new Map(options.bindings.map((b) => [b.name, b]));

  /** The recorded answer of a call that has a row. */
  async function answerOf(
    row: NonNullable<Awaited<ReturnType<typeof recordedToolCall>>>,
  ): Promise<ToolOutcome> {
    if (row.state === 'unknown') {
      return { kind: 'unknown', recoveryRef: row.effectKey };
    }
    if (row.state === 'not_invoked') {
      return { kind: 'cancelled', effect: 'none' };
    }
    if (row.resultTextId === null) {
      return SYNTHESIZED;
    }
    const stored = (await readTexts(db, storyId, [row.resultTextId])).get(
      row.resultTextId,
    );
    if (stored?.state !== 'present') {
      return SYNTHESIZED;
    }
    const kept: unknown = JSON.parse(stored.text);
    if (!isStoredOutcome(kept)) {
      return SYNTHESIZED;
    }
    return kept.kind === 'ok'
      ? { kind: 'ok', output: kept.output }
      : { kind: 'recoverable', code: kept.code };
  }

  /** Stores the call's row and result; a row a write's own transaction made only gains its result. */
  async function record(
    call: ToolInvocation,
    state: 'applied' | 'not_invoked' | 'unknown',
    inputDigest: string,
    outcome: ToolOutcome | undefined,
  ): Promise<void> {
    const prepared =
      outcome === undefined
        ? undefined
        : await prepareText(JSON.stringify(outcome));
    await db.transaction(async (tx) => {
      await lockStoryRoot(tx, storyId);
      const resultTextId =
        prepared === undefined ? null : await putText(tx, storyId, prepared);
      await tx
        .insert(storyToolCall)
        .values({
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
    });
  }

  async function invokeTool(call: ToolInvocation): Promise<ToolOutcome> {
    const recorded = await recordedToolCall(db, attemptId, call.effectKey);
    if (recorded !== undefined) {
      return answerOf(recorded);
    }
    const binding = byName.get(call.toolName);
    if (binding === undefined) {
      await record(
        call,
        'not_invoked',
        digestOf(call.toolName, call.input),
        undefined,
      );
      return { kind: 'recoverable', code: 'unknown-tool' };
    }
    const result = await binding.invoke(call.input, {
      effectKey: call.effectKey,
      signal,
    });
    const digest =
      result.custody?.intentSha256 ?? digestOf(call.toolName, call.input);
    const { outcome } = result;
    if (outcome.kind === 'unknown') {
      // A commit whose acknowledgement was lost left its row: that is a success, not an unknown.
      const row = await recordedToolCall(db, attemptId, call.effectKey);
      if (row !== undefined) {
        return answerOf(row);
      }
      await record(call, 'unknown', digest, undefined);
      return outcome;
    }
    const ran =
      binding.kind === 'read' || result.disposition.kind === 'known-applied';
    await record(
      call,
      ran ? 'applied' : 'not_invoked',
      digest,
      outcome.kind === 'ok' || outcome.kind === 'recoverable'
        ? outcome
        : undefined,
    );
    return outcome;
  }

  return { invokeTool };
}
