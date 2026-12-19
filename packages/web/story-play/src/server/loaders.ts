import 'server-only';

import { requestJson } from '@offscreen/web-http/server';
import {
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/renewal/schemas';
import { problemSchema } from '../wire';

export interface LoadStoryViewInput {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
  storyId: string;
}

/**
 * The first render's story read. Anything but a valid 200 is `undefined`: the screen then
 * reads for itself and tells a refusal from an outage.
 */
export async function loadStoryView({
  apiOrigin,
  cookie,
  ownerTag,
  storyId,
}: LoadStoryViewInput): Promise<StoryView | undefined> {
  try {
    return await requestJson({
      origin: apiOrigin,
      cookie,
      path: `/api/stories/${encodeURIComponent(storyId)}`,
      ownerTag,
      schema: storyViewSchema,
      problemSchema,
    });
  } catch {
    return undefined;
  }
}
