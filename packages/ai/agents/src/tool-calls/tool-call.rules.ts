import { createHash } from 'node:crypto';
import type {
  InvocationResult,
  LocalToolBinding,
} from '../tools/invocation.types.js';
import type { ToolOutcome } from '../ports/ports.types.js';
import type { CallSummary } from './tool-call.types.js';

/** What a stored result holds: only a success or a refusal the model sees is kept. */
export interface StoredOutcome {
  kind: 'ok' | 'recoverable';
  output: Extract<ToolOutcome, { kind: 'ok' }>['output'];
  code: string;
  detail?: string;
}

const SYNTHESIZED: ToolOutcome = { kind: 'ok', output: 'done' };

export const digestCall = (tool: string, input: unknown): string =>
  createHash('sha256').update(JSON.stringify({ tool, input })).digest('hex');

const isStoredOutcome = (value: unknown): value is StoredOutcome =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  (value.kind === 'ok' || value.kind === 'recoverable');

export function parseStoredOutcome(text: string): StoredOutcome | undefined {
  const kept: unknown = JSON.parse(text);
  return isStoredOutcome(kept) ? kept : undefined;
}

/** The recorded answer of a call whose effect is known, from its row's state and the result it kept. */
export function decideRecordedAnswer(
  state: string,
  kept: StoredOutcome | undefined,
): ToolOutcome {
  // AGT-172: a refused write is recorded as not invoked, and its refusal is what was answered.
  if (kept?.kind === 'recoverable') {
    const { code, detail } = kept;
    return {
      kind: 'recoverable',
      code,
      ...(detail === undefined ? {} : { detail }),
    };
  }
  if (state === 'not_invoked') {
    return { kind: 'cancelled', effect: 'none' };
  }
  return kept === undefined ? SYNTHESIZED : { kind: 'ok', output: kept.output };
}

/** A call's record with what its kept result says about it, never the result (AGT-201). */
export function summarizeCall(
  {
    effectKey,
    tool,
    state,
    recordedAt,
  }: Pick<CallSummary, 'effectKey' | 'tool' | 'state' | 'recordedAt'>,
  text: string | undefined,
): CallSummary {
  const call = { effectKey, tool, state, recordedAt };
  const kept = text === undefined ? undefined : parseStoredOutcome(text);
  if (text === undefined || kept === undefined) {
    return call;
  }
  return {
    ...call,
    outcome: kept.kind,
    ...(kept.kind === 'recoverable' ? { code: kept.code } : {}),
    resultSize: Buffer.byteLength(text),
  };
}

/** What is kept of a call that ran to a known end: whether it took effect, and its answer (AGT-172). */
export function describeResult(
  kind: LocalToolBinding['kind'],
  { outcome, disposition }: Pick<InvocationResult, 'outcome' | 'disposition'>,
): { state: 'applied' | 'not_invoked'; outcome: ToolOutcome | undefined } {
  const ran = kind === 'read' || disposition.kind === 'known-applied';
  const kept = outcome.kind === 'ok' || outcome.kind === 'recoverable';
  return {
    state: ran ? 'applied' : 'not_invoked',
    outcome: kept ? outcome : undefined,
  };
}

/**
 * A copy, not withdrawn, that was cancelled from outside or failed with an operation error before it
 * had any effect: the call has not run (AGT-171).
 */
export const isAbandoned = (
  outcome: ToolOutcome,
  wasWithdrawn: boolean,
): boolean =>
  !wasWithdrawn &&
  (outcome.kind === 'cancelled' ||
    (outcome.kind === 'failed' && outcome.code === 'operation-error')) &&
  outcome.effect === 'none';

/** A read changes nothing, so its record without a result has no answer yet (AGT-169). */
export const isUnanswered = (
  kind: LocalToolBinding['kind'] | undefined,
  {
    state,
    resultTextId,
  }: { readonly state: string; readonly resultTextId: string | null },
): boolean => kind === 'read' && state === 'applied' && resultTextId === null;

/** AGT-173: the agent gets no result of work that finished after its scope was erased. */
export const decideErasedAnswer = (
  state: 'applied' | 'not_invoked',
): ToolOutcome => ({
  kind: 'cancelled',
  effect: state === 'applied' ? 'applied' : 'none',
});
