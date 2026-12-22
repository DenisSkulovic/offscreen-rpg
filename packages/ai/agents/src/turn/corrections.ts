// What a turn answers when a reply broke a turn rule it can correct (AGT-12, AGT-29, AGT-81, AGT-82).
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
  refusal: Readonly<{
    /** The ordinal of the first call. */
    first: number;
    code: 'submission-not-alone' | 'too-many-calls' | 'tool-limit';
    detail?: string | undefined;
  }>,
): Refused[] {
  const { first, code, detail } = refusal;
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

/** AGT-82: what the results of a batch over the per-step limit say. */
export const tooManyCalls = (proposed: number, limit: number): string =>
  `one reply may propose at most ${String(limit)} tool calls, and this one proposed ${String(proposed)}; none ran`;

/** AGT-12: what the results of a batch past the tool-attempt limit say. */
export const attemptsExceeded = (proposed: number, left: number): string =>
  `${String(left)} more tool call${left === 1 ? ' is' : 's are'} left for this work, and this reply proposed ${String(proposed)}; none ran`;

/** AGT-81: the message that follows a text answer under a tool terminal. */
export const toolReminder = (submission: string): ModelMessage => ({
  role: 'user',
  content: `Every reply must call a tool. To finish, call ${submission}.`,
});
