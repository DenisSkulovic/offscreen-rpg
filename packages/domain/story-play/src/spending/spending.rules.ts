import type { Refusal } from '../story/story-play.types.js';

/** Usage's reasons that a participant meets, in their words; any other reason is a defect (SP-36). */
export function spendingRefusal(reason: string): Refusal | undefined {
  switch (reason) {
    case 'account_limit_exceeded':
      return { refused: 'allowance_used_up' };
    case 'platform_limit_exceeded':
    case 'payer_missing':
      return { refused: 'writing_unavailable' };
    case 'frozen':
      return { refused: 'writing_paused' };
    // Of a step (SP-460); a picture has its own word in `toStoryRefusal`.
    case 'too_many_open':
      return { refused: 'steps_running' };
    default:
      return undefined;
  }
}
