import { createHash } from 'node:crypto';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { Db } from '@offscreen/db';
import { recordedToolCall } from './tool-calls.js';
import { answerOf, recordCall, settleUnknown } from './tool-results.js';

export interface ToolRuntimeOptions {
  readonly db: Db;
  readonly storyId: string;
  /** The attempt, which is also the Agents turn id the effect keys are built from (SP-57). */
  readonly attemptId: string;
  readonly bindings: readonly LocalToolBinding[];
  readonly signal: AbortSignal;
}

export const digestOf = (tool: string, input: unknown): string =>
  createHash('sha256').update(JSON.stringify({ tool, input })).digest('hex');

/**
 * The tool runtime of one attempt (SP-57): a call is identified by its effect key. A redelivered
 * call answers its recorded result and never runs again; a write whose commit is recorded but
 * whose result was not stored answers a success; a call whose acknowledgement was lost and
 * that left no row is recorded `unknown`, for good. Every call, reads included, ends with a row.
 */
export function createToolRuntime(options: ToolRuntimeOptions) {
  const { db, storyId, attemptId, signal } = options;
  const scope = { storyId, attemptId };
  const byName = new Map(options.bindings.map((b) => [b.name, b]));

  async function settle(
    binding: LocalToolBinding,
    call: ToolInvocation,
    result: Awaited<ReturnType<LocalToolBinding['invoke']>>,
  ): Promise<ToolOutcome> {
    const digest =
      result.custody?.intentSha256 ?? digestOf(call.toolName, call.input);
    const { outcome } = result;
    if (outcome.kind === 'unknown') {
      return settleUnknown(db, scope, call, { outcome, inputDigest: digest });
    }
    const ran =
      binding.kind === 'read' || result.disposition.kind === 'known-applied';
    const kept = outcome.kind === 'ok' || outcome.kind === 'recoverable';
    const erased = await recordCall(db, scope, call, {
      state: ran ? 'applied' : 'not_invoked',
      inputDigest: digest,
      outcome: kept ? outcome : undefined,
    });
    // The story was erased meanwhile: the agent gets no result of the late work (SP-204).
    return erased
      ? { kind: 'cancelled', effect: ran ? 'applied' : 'none' }
      : outcome;
  }

  async function invokeTool(call: ToolInvocation): Promise<ToolOutcome> {
    const recorded = await recordedToolCall(db, attemptId, call.effectKey);
    if (recorded !== undefined) {
      return answerOf(db, storyId, recorded);
    }
    const binding = byName.get(call.toolName);
    if (binding === undefined) {
      const digest = digestOf(call.toolName, call.input);
      const erased = await recordCall(db, scope, call, {
        state: 'not_invoked',
        inputDigest: digest,
        outcome: undefined,
      });
      return erased
        ? { kind: 'cancelled', effect: 'none' }
        : { kind: 'recoverable', code: 'unknown-tool' };
    }
    const result = await binding.invoke(call.input, {
      effectKey: call.effectKey,
      signal,
    });
    return settle(binding, call, result);
  }

  return { invokeTool };
}
