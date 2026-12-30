import { requestJson } from '@offscreen/web-http';
import { passagePath, sendRequest } from './queries';

const illustrationPath = (storyId: string, passage: number) =>
  `${passagePath(storyId, passage)}/illustration`;

/** Where the stored image is read (SPW-83); an `<img>` sends no header, so the owner tag is `?owner=`. */
export const illustrationImagePath = (
  ownerTag: string,
  storyId: string,
  passage: number,
) =>
  `${illustrationPath(storyId, passage)}?owner=${encodeURIComponent(ownerTag)}`;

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

/** Asks for the illustration of a passage, or for one picture that it offers. */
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
  offer?: AskedOffer | undefined;
  /** Aborted when the session scope ends. */
  signal?: AbortSignal | undefined;
}) =>
  requestJson({
    ...(offer
      ? sendRequest(ownerTag, offerPath(storyId, passage, offer.number), {
          lastAttempt: offer.lastAttempt,
        })
      : sendRequest(ownerTag, illustrationPath(storyId, passage))),
    ...(signal && { signal }),
  });
