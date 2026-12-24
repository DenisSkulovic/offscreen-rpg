import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { requestJson } from '@offscreen/web-http/server';
import { storyViewOptions, storyViewRequest } from '../queries';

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
  await client
    .query({
      ...storyViewOptions(ownerTag, storyId),
      queryFn: async () => ({
        kind: 'story' as const,
        view: await requestJson({
          ...storyViewRequest(ownerTag, storyId),
          origin: apiOrigin,
          cookie,
        }),
      }),
    })
    .catch(() => undefined);
  return dehydrate(client);
}
