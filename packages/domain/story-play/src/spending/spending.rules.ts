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
    default:
      return undefined;
  }
}

/** Whose wording a refused payer or operation gets: the steps' or the illustrations'. */
export type RefusalWording = 'step' | 'illustration';

/** What a Usage reason that is no participant's refusal says (SP-36). */
export function describeRefused(
  wording: RefusalWording,
  what: 'payer' | 'operation',
  reason: string,
): string {
  return wording === 'step'
    ? `Usage refused the ${what}: ${reason}`
    : `Usage refused: ${reason}`;
}
