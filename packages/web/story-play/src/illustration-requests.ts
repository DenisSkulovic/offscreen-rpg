import { requestJson } from '@offscreen/web-http';
import { passagePath, sendRequest } from './queries';

/** One of the pictures that a passage offers, and the latest attempt at it that was seen. */
export interface AskedOffer {
  number: number;
  lastAttempt: string | null;
}

const offerPath = (storyId: string, passage: number, offer: number) =>
  `${passagePath(storyId, passage)}/illustrations/${String(offer)}`;

export const offerImagePath = (
  ownerTag: string,
  storyId: string,
  passage: number,
  offer: number,
) =>
  `${offerPath(storyId, passage, offer)}?owner=${encodeURIComponent(ownerTag)}`;

/** Asks for one picture that a passage offers. */
export const postIllustration = ({
  ownerTag,
  storyId,
  passage,
  offer,
  signal,
}: {
  ownerTag: string;
  storyId: string;
  passage: number;
  offer: AskedOffer;
  /** Aborted when the session scope ends. */
  signal?: AbortSignal | undefined;
}) =>
  requestJson({
    ...sendRequest(ownerTag, offerPath(storyId, passage, offer.number), {
      lastAttempt: offer.lastAttempt,
    }),
    ...(signal && { signal }),
  });
