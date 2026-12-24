import { problemSchema, requestJson } from '@offscreen/web-http';
import { acknowledgementSchema } from './wire';

const path = (storyId: string, passage: number) =>
  `/api/stories/${encodeURIComponent(storyId)}/passages/${String(passage)}/illustration`;

/** Where the stored image is read (SPW-45); an `<img>` sends no header, so the owner tag is `?owner=`. */
export const illustrationImagePath = (
  ownerTag: string,
  storyId: string,
  passage: number,
) => `${path(storyId, passage)}?owner=${encodeURIComponent(ownerTag)}`;

/** Asks for the illustration of a passage with the maximum shown; asking again returns the live one. */
export function postIllustration(
  ownerTag: string,
  storyId: string,
  passage: number,
  maximum: string,
) {
  return requestJson({
    path: path(storyId, passage),
    ownerTag,
    schema: acknowledgementSchema,
    problemSchema,
    method: 'POST',
    body: { maximum },
    expectedStatus: 202,
  });
}
