import { createScriptedReply } from '@offscreen/models/execution';

import type { CaseReply } from '../cases/case.types.js';
import { SCRIPTED_MODEL } from './scripted-route.types.js';

/** The scripted supplier of one trial: it answers each request with the next reply of the step. */
export class ReplyQueueState {
  private replies: readonly CaseReply[] = [];
  private asked = 0;
  private generations = 0;

  /** The replies of the next step, in place of those of the step before. */
  load(replies: readonly CaseReply[]): void {
    this.replies = replies;
    this.asked = 0;
  }

  get hasRunOut(): boolean {
    return this.asked > this.replies.length;
  }

  get left(): number {
    return Math.max(0, this.replies.length - this.asked);
  }

  readonly script = (): Response => {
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
