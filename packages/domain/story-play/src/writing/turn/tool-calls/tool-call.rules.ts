import { createHash } from 'node:crypto';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolOutcome } from '@offscreen/agents/turn';

/** What a stored result holds: only a success or a refusal the model sees is kept. */
export interface StoredOutcome {
  kind: 'ok' | 'recoverable';
  output: Extract<ToolOutcome, { kind: 'ok' }>['output'];
  code: string;
  detail?: string;
}

type Invoked = Awaited<ReturnType<LocalToolBinding['invoke']>>;

/** The tool that ends a turn: its effect is the seal of the attempt. */
export const SUBMIT = 'submit';

/** What an accepted submission answers, for one that is not run again (SP-248). */
export const decideSealedSubmission = (attemptId: string): Invoked => ({
  outcome: { kind: 'ok', output: { sealed: true } },
  disposition: { kind: 'known-applied', receiptRef: attemptId },
});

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
  // SP-57: a refused write is recorded as not invoked, and its refusal is what was answered.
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

/** What is kept of a call that ran to a known end: whether it took effect, and its answer (SP-57). */
export function describeResult(
  kind: LocalToolBinding['kind'],
  { outcome, disposition }: Pick<Invoked, 'outcome' | 'disposition'>,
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
 * had any effect: the call has not run (SP-280).
 */
export const isAbandoned = (
  outcome: ToolOutcome,
  wasWithdrawn: boolean,
): boolean =>
  !wasWithdrawn &&
  (outcome.kind === 'cancelled' ||
    (outcome.kind === 'failed' && outcome.code === 'operation-error')) &&
  outcome.effect === 'none';

/** The kinds of what was thrown, down its causes: names and codes, never a message (SP-281, SP-174). */
export function describeCause(cause: unknown): string {
  const kinds: string[] = [];
  let thrown = cause;
  while (thrown instanceof Error && kinds.length < 5) {
    const code =
      'code' in thrown &&
      typeof thrown.code === 'string' &&
      /^\w{1,40}$/u.test(thrown.code)
        ? ` ${thrown.code}`
        : '';
    kinds.push(`${thrown.name}${code}`);
    thrown = thrown.cause;
  }
  return kinds.length === 0 ? 'no error' : kinds.join(', ');
}

/** A read changes nothing, so its record without a result has no answer yet (SP-283). */
export const isUnanswered = (
  kind: LocalToolBinding['kind'] | undefined,
  {
    state,
    resultTextId,
  }: { readonly state: string; readonly resultTextId: string | null },
): boolean => kind === 'read' && state === 'applied' && resultTextId === null;

/** SP-204: the agent gets no result of work that finished after its story was erased. */
export const decideErasedAnswer = (
  state: 'applied' | 'not_invoked',
): ToolOutcome => ({
  kind: 'cancelled',
  effect: state === 'applied' ? 'applied' : 'none',
});
