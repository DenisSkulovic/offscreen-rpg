import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { requestJson } from '@offscreen/web-http/server';
import {
  type StorySnapshot,
  storyViewOptions,
  storyViewRequest,
} from '../queries';

interface LoadStoryViewInput {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
  storyId: string;
}

/**
 * The first render's story read, for the page's `HydrationBoundary` (SPW-35). A failed read is
 * left out: the screen then reads in the browser, where a refusal and an outage are told apart.
 */
export async function loadStoryView({
  apiOrigin,
  cookie,
  ownerTag,
  storyId,
}: LoadStoryViewInput): Promise<DehydratedState> {
  const client = new QueryClient();
  try {
    const view = await requestJson({
      ...storyViewRequest(ownerTag, storyId),
      origin: apiOrigin,
      cookie,
    });
    const story: StorySnapshot = { kind: 'story', view, rendered: true };
    client.setQueryData(storyViewOptions(ownerTag, storyId).queryKey, story, {
      updatedAt: OLDEST,
    });
  } catch {
    // The screen reads the story itself.
  }
  return dehydrate(client);
}

/**
 * Hydration keeps whichever is newer by the time each side wrote down. Older than any time, this
 * read is used only where the browser holds none, whatever the two clocks say (SPW-40).
 */
const OLDEST = 1;
