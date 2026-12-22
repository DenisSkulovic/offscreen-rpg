// What a turn answers when a reply broke a turn rule it can correct (AGT-29, AGT-81, AGT-82).
import type { ModelMessage } from 'ai';
import type { ProposedCall, ToolOutcome, TurnPorts } from './ports.js';

type Refused = Extract<ToolOutcome, { kind: 'recoverable' }>;

/**
 * AGT-29, AGT-80, AGT-82: the results of a batch none of whose calls runs, each told to the consumer
 * first. Its report never changes the turn.
 */
export function refuseEach(
  ports: Pick<TurnPorts, 'callRefused'>,
  calls: readonly ProposedCall[],
  first: number,
  code: 'submission-not-alone' | 'too-many-calls',
  detail?: string,
): Refused[] {
  return calls.map((call, i) => {
    try {
      ports.callRefused?.({
        ordinal: first + i,
        toolName: call.toolName,
        code,
      });
    } catch {
      // A consumer's failure is its own.
    }
    return {
      kind: 'recoverable',
      code,
      ...(detail !== undefined && { detail }),
    };
  });
}

/** AGT-82: a batch over the per-step limit; each result names the limit. */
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
