// The identity of every sentence a turn itself can write to the model (AGT-200). Node only.
import { createHash } from 'node:crypto';
import * as resultWording from '../context/result-wording.rules.js';
import * as turnWording from '../turn/turn-wording.rules.js';

export type TurnWording = typeof turnWording & typeof resultWording;

// What each sentence says for sample values: every branch, and lists of two items or more. A
// sentence without a sample does not compile.
// Names are sorted by code unit, so that no locale of the machine changes the digest.
const SAMPLES = {
  severalSubmissions: (w) => [w.severalSubmissions(2)],
  heldBack: (w) => [w.heldBack(['first', 'second'])],
  failedCall: (w) => [w.failedCall('tool', 0, 'code')],
  notOffered: (w) => [
    w.notOffered([0], ['first', 'second']),
    w.notOffered([0, 1], ['first', 'second']),
  ],
  tooManyCalls: (w) => [w.tooManyCalls(3, 2)],
  attemptsExceeded: (w) => [w.attemptsExceeded(3, 1), w.attemptsExceeded(3, 2)],
  toolReminder: (w) => [w.toolReminder('submit')],
  finalInstructions: (w) => [
    w.finalInstructions('instructions', undefined),
    w.finalInstructions('instructions', 'submit'),
  ],
  WHAT_TO_DO: (w) =>
    [...w.WHAT_TO_DO.keys()]
      .toSorted()
      .map((code) => [code, w.WHAT_TO_DO.get(code)]),
  tooLargeNote: (w) =>
    [true, false].map((changed) =>
      w.tooLargeNote({ bytes: 2, allowed: 1, changed }),
    ),
} satisfies Record<keyof TurnWording, (wording: TurnWording) => unknown>;

export function digestTurnWording(wording: TurnWording): string {
  const said = Object.entries(SAMPLES)
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, sample]) => [name, sample(wording)]);
  return createHash('sha256').update(JSON.stringify(said)).digest('hex');
}

/** AGT-200: of the sentences the running program has. */
export const turnWordingDigest = (): string =>
  digestTurnWording({ ...turnWording, ...resultWording });
