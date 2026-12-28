// Every sentence a turn itself writes to the model (AGT-9, AGT-11, AGT-12, AGT-81, AGT-107, AGT-108, AGT-113).
import type { ModelMessage } from 'ai';

/** AGT-108: what the result of each of several submissions says. */
export const severalSubmissions = (count: number): string =>
  `one reply may hold one submission, and this one held ${String(count)}; send one`;

/** AGT-107: what a submission held back by other calls of its reply says. */
export const heldBack = (failed: readonly string[]): string =>
  `not run, because these calls of the same reply did not succeed: ${failed.join(', ')}. Correct them, then submit again`;

/** `call 2`, or `calls 2, 3`, counted from 1. */
const namePlaces = (places: readonly number[]): string =>
  `${places.length === 1 ? 'call' : 'calls'} ${places.map((p) => String(p + 1)).join(', ')} of this reply`;

/** AGT-9: what the results of a batch that calls a tool not offered say. */
export const notOffered = (
  places: readonly number[],
  offered: readonly string[],
): string =>
  `${namePlaces(places)}: no such tool is offered now; offered: ${offered.join(', ')}`;

/** AGT-11: what the results of a batch that repeats a call id say. */
export const idRepeated = (places: readonly number[]): string =>
  `${namePlaces(places)}: the call id was used before`;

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

/** AGT-113: the instructions of a final step, and how to finish; never what to write. */
export function finalInstructions(
  instructions: string,
  submission: string | undefined,
): string {
  const finishing =
    submission === undefined
      ? 'Produce the final result now from the known work. Do not call tools.'
      : `Submit the final result now from the known work by calling ${submission}. Call no other tool.`;
  return `${instructions}\n\n${finishing}`;
}
