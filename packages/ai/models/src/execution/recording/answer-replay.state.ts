import { toWireDigest } from '../transport/transport.rules.js';
import type { WireScript } from '../transport/transport.types.js';
import { toReplayedResponse } from './recorded-answer.mapper.js';
import { recordedAnswerSchema } from './recorded-answer.schema.js';
import type { RecordedAnswer } from './recorded-answer.schema.js';
import { RecordingMissError } from './recording.errors.js';

/** The recorded answers of one run, each given once to the request it answered, as a scripted transport's `script` (MOD-205 to MOD-209). */
export class AnswerReplayState {
  /** The answers not yet given, by digest, in the order recorded. */
  private readonly waiting = new Map<string, RecordedAnswer[]>();
  private readonly missed: string[] = [];

  constructor(answers: readonly unknown[]) {
    for (const given of answers) {
      const answer = recordedAnswerSchema.parse(given);
      const queue = this.waiting.get(answer.requestSha256) ?? [];
      this.waiting.set(answer.requestSha256, [...queue, answer]);
    }
  }

  /** The digest of each request that no answer fitted. */
  get misses(): readonly string[] {
    return [...this.missed];
  }

  /** How many recorded answers no request has taken. */
  get unused(): number {
    return [...this.waiting.values()].reduce(
      (total, queue) => total + queue.length,
      0,
    );
  }

  /** A miss throws here, so the scripted client sends the request nowhere. */
  readonly script: WireScript = (wire) => {
    const digest = toWireDigest(wire);
    const answer = this.waiting.get(digest)?.shift();
    if (answer === undefined) {
      this.missed.push(digest);
      throw new RecordingMissError(digest);
    }
    return toReplayedResponse(answer);
  };
}
