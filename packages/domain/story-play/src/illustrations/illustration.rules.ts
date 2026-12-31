import { spendingRefusal } from '../spending/spending.rules.js';
import type { Refusal } from '../story/story-play.types.js';
import type {
  IllustrationOpening,
  PassagePicture,
} from '@offscreen/illustrations';
import type { Picture } from '@offscreen/illustrations/schemas';

/**
 * What a participant is told when an illustration is not opened (SP-36, SP-211); none for
 * an answer of Usage that is no refusal of theirs.
 */
export function toStoryRefusal(
  refused:
    | Exclude<IllustrationOpening, { readonly illustrationId: string }>
    // Only a request for an offer can be behind what has happened since (SP-421).
    | { readonly refused: 'out_of_date' },
): Refusal | undefined {
  switch (refused.refused) {
    case 'not_found':
    case 'out_of_date':
      return { refused: refused.refused };
    case 'no_generator':
      return { refused: 'writing_unavailable' };
    case 'not_funded':
      return refused.code === 'too_many_open'
        ? { refused: 'pictures_running' }
        : spendingRefusal(refused.code);
  }
}

/**
 * SP-423: what somebody who may not play is given of a passage's pictures: those pending or shown,
 * without the attempt and whether one can be asked for.
 */
export function toReaderPictures(
  pictures: readonly PassagePicture[],
): Picture[] {
  return pictures.flatMap((picture): Picture[] => {
    if (picture.state !== 'pending' && picture.state !== 'shown') {
      return [];
    }
    const { attempt: _attempt, canAsk: _canAsk, ...seen } = picture;
    return [seen];
  });
}
