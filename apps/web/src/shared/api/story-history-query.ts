import { infiniteQueryOptions } from '@tanstack/react-query';
import {
  storyHistorySchema,
  type StoryHistory,
} from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

/** `undefined` = latest page; positive int = older-than sequence cursor. */
export type StoryHistoryPageParam = number | undefined;

export async function readStoryHistoryPage(
  capture: OwnerCapture,
  storyId: string,
  before: StoryHistoryPageParam,
  signal?: AbortSignal,
): Promise<StoryHistory> {
  const query = before === undefined ? '' : `?before=${before}`;
  const response = await webFetch(
    capture,
    `/stories/${storyId}/history${query}`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    const error = new Error('Unavailable') as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  const parsed = storyHistorySchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

/** Viewer+story chronology: numeric `before` continuation. */
export function storyHistoryInfiniteOptions(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
) {
  return infiniteQueryOptions({
    queryKey: queryKeys.storyHistory(viewerId, storyId),
    queryFn: ({ pageParam, signal }) =>
      readStoryHistoryPage(capture, storyId, pageParam, signal),
    initialPageParam: undefined as StoryHistoryPageParam,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    staleTime: STALE.historyOrSettingsMs,
  });
}
