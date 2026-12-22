import { refuse } from '../refusal.mapper.js';
import type { Refusal } from '../story-play.types.js';

/** Usage's reasons that a participant meets, in their words; any other reason is a defect (SP-36). */
export function spendingRefusal(reason: string): Refusal | undefined {
  switch (reason) {
    case 'account_limit_exceeded':
      return refuse('allowance_used_up');
    case 'platform_limit_exceeded':
    case 'payer_missing':
      return refuse('writing_unavailable');
    case 'frozen':
      return refuse('writing_paused');
    default:
      return undefined;
  }
}
