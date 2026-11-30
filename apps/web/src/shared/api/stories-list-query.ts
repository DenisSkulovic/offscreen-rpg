import { infiniteQueryOptions } from '@tanstack/react-query';
import {
  storyListSchema,
  type StoryList,
} from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export type StoriesListPageParam = string | null;

export async function readStoriesListPage(
  capture: OwnerCapture,
  before: StoriesListPageParam,
  signal?: AbortSignal,
): Promise<StoryList> {
  const url =
    before === null
      ? '/stories'
      : `/stories?before=${encodeURIComponent(before)}`;
  const response = await webFetch(
    capture,
    url,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    const error = new Error('Unavailable') as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  const parsed = storyListSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

/** Viewer-scoped live stories: UUID `before` continuation (not draft/history cursors). */
export function storiesListInfiniteOptions(
  capture: OwnerCapture,
  viewerId: string,
) {
  return infiniteQueryOptions({
    queryKey: queryKeys.storiesList(viewerId),
    queryFn: ({ pageParam, signal }) =>
      readStoriesListPage(capture, pageParam, signal),
    initialPageParam: null as StoriesListPageParam,
    getNextPageParam: (last) => last.nextBefore,
    staleTime: STALE.draftOrListMs,
  });
}
