import { createHash } from 'node:crypto';

import {
  AnswerReplayState,
  createScriptedReply,
} from '@offscreen/models/execution';
import type { RecordedAnswer, WireScript } from '@offscreen/models/execution';

import type { CaseReply } from '../cases/case.types.js';
import { SCRIPTED_MODEL } from './scripted-route.types.js';

/**
 * The scripted supplier of one trial: it answers each request with the next reply of the step, or a
 * measured step of a replay from its recording (EVL-78). It keeps the answers to the measured steps.
 */
export class ReplyQueueState {
  private replies: readonly CaseReply[] = [];
  private asked = 0;
  private generations = 0;
  private readonly digests: string[] = [];
  private readonly replay: AnswerReplayState | undefined;
  private measured = false;
  private readonly kept: RecordedAnswer[] = [];

  /** `recorded` are the answers that a replay gives. */
  constructor(recorded?: readonly unknown[]) {
    this.replay = recorded && new AnswerReplayState(recorded);
  }

  /** The replies of the next step, in place of those of the step before. */
  load(replies: readonly CaseReply[], measured = false): void {
    this.measured = measured;
    this.replies = measured && this.replay ? [] : replies;
    this.asked = 0;
  }

  /** The answers to the measured steps, in order (EVL-73). */
  get answers(): readonly RecordedAnswer[] {
    return [...this.kept];
  }

  /** The digest of the first request of the replay that no answer fitted (EVL-80). */
  get missed(): string | undefined {
    return this.replay?.misses[0];
  }

  /** How many answers of the replay no request has taken (EVL-81). */
  get unused(): number {
    return this.replay?.unused ?? 0;
  }

  readonly record = (answer: RecordedAnswer): void => {
    if (this.measured) {
      this.kept.push(answer);
    }
  };

  /** The SHA-256 of every request of the trial, in order (EVL-45). */
  get requests(): readonly string[] {
    return [...this.digests];
  }

  /** The replies of this step that the model was given (EVL-46). */
  get given(): readonly CaseReply[] {
    return this.replies.slice(0, this.asked);
  }

  get hasRunOut(): boolean {
    return this.asked > this.replies.length;
  }

  get left(): number {
    return Math.max(0, this.replies.length - this.asked);
  }

  readonly script: WireScript = (wire) => {
    this.digests.push(createHash('sha256').update(wire).digest('hex'));
    if (this.measured && this.replay) {
      return this.replay.script(wire);
    }
    const reply = this.replies[this.asked];
    this.asked += 1;
    if (reply === undefined) {
      return Response.json(
        { error: { message: 'no scripted reply is left' } },
        { status: 400 },
      );
    }
    this.generations += 1;
    return createScriptedReply({
      ...SCRIPTED_MODEL,
      id: `gen-${String(this.generations)}`,
      calls: reply.calls,
    });
  };
}
