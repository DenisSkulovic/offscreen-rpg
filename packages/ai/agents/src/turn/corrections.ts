// What a turn answers when a reply broke a turn rule it can correct (AGT-29, AGT-80, AGT-81).
import type { ModelMessage } from 'ai';
import type { ProposedCall, ToolOutcome } from './ports.js';

type Refused = Extract<ToolOutcome, { kind: 'recoverable' }>;

/** AGT-29: a submission in a batch with other calls; none of them runs. */
export const notAlone = (calls: readonly ProposedCall[]): Refused[] =>
  calls.map(() => ({ kind: 'recoverable', code: 'submission-not-alone' }));

/** AGT-80: a batch over the per-step limit; each result names the limit. */
export function tooManyCalls(
  calls: readonly ProposedCall[],
  maxCallsPerStep: number,
): Refused[] {
  const detail = `one reply may propose at most ${String(maxCallsPerStep)} tool calls, and this one proposed ${String(calls.length)}; none ran`;
  return calls.map(() => ({
    kind: 'recoverable',
    code: 'too-many-calls',
    detail,
  }));
}

/** AGT-81: the message that follows a text answer under a tool terminal. */
export const toolReminder = (submission: string): ModelMessage => ({
  role: 'user',
  content: `Every reply must call a tool. To finish, call ${submission}.`,
});
