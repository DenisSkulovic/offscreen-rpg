// Every sentence a turn itself writes to the model (AGT-12, AGT-81, AGT-107, AGT-108, AGT-113).
import type { ModelMessage } from 'ai';

/** AGT-108: what the result of each of several submissions says. */
export const severalSubmissions = (count: number): string =>
  `one reply may hold one submission, and this one held ${String(count)}; send one`;

/** AGT-107: what a submission held back by other calls of its reply says. */
export const heldBack = (failed: readonly string[]): string =>
  `not run, because these calls of the same reply did not succeed: ${failed.join(', ')}. Correct them, then submit again`;

/** AGT-12: what the results of a batch over the per-step limit say. */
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

/** The instructions of a final step: finish now, by submitting when the terminal is a tool. */
export function finalInstructions(
  instructions: string,
  submission: string | undefined,
): string {
  const finishing =
    submission === undefined
      ? 'Produce the final result now from the known work. Do not call tools.'
      : `Submit the final result now from the known work by calling ${submission}. Call no other tool.`;
  return `${instructions}\n\n${finishing} State plainly what is incomplete.`;
}
