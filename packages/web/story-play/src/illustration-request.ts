import { requestJson } from '@offscreen/web-http';
import { acknowledgementSchema, problemSchema } from './wire';

const path = (storyId: string, passage: number) =>
  `/api/stories/${encodeURIComponent(storyId)}/passages/${String(passage)}/illustration`;

/** Where the stored image of a shown illustration is read (SPW-45). */
export const illustrationPath = path;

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
