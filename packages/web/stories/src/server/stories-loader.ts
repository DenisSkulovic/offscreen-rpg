import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { requestJson } from '@offscreen/web-http/server';
import { storyListOptions, storyPageRequest } from '../queries';

interface StoriesLoaderInput {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
}

/**
 * The first page of the stories, for the page's `HydrationBoundary` (STW-28). A failed read is left
 * out, never answered as empty: the screen then reads in the browser, where a lost session is handled.
 */
export async function loadStories({
  apiOrigin,
  cookie,
  ownerTag,
}: StoriesLoaderInput): Promise<DehydratedState> {
  const client = new QueryClient();
  await client
    .infiniteQuery({
      ...storyListOptions(ownerTag),
      queryFn: () =>
        requestJson({
          ...storyPageRequest(ownerTag),
          origin: apiOrigin,
          cookie,
        }),
    })
    .catch(() => undefined);
  return dehydrate(client);
}
