import type { RefusalCode } from './schemas/refusals.js';
import type { Refusal } from './story-play.types.js';

/** A refusal code as the answer a command gives. */
export const refuse = (
  refused: Exclude<RefusalCode, 'maximum_changed'>,
): Refusal => ({ refused });
