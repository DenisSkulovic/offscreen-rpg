import { spendingRefusal } from '../spending/spending.rules.js';
import type { Refusal } from '../story/story-play.types.js';
import type { IllustrationOpening } from './passage-illustration/illustration.types.js';

/**
 * What a participant is told when an illustration is not opened (SP-36, SP-209, SP-211); none for
 * an answer of Usage that is no refusal of theirs.
 */
export function toStoryRefusal(
  refused: Exclude<IllustrationOpening, { readonly illustrationId: string }>,
): Refusal | undefined {
  switch (refused.refused) {
    case 'no_generator':
      return { refused: 'writing_unavailable' };
    case 'maximum_changed':
      return { refused: 'maximum_changed', maximum: refused.maximum };
    case 'not_funded':
      return spendingRefusal(refused.code);
  }
}
