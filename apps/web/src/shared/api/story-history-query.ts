import { infiniteQueryOptions } from '@tanstack/react-query';
import {
  storyHistorySchema,
  type StoryHistory,
} from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import {
  assertCurrentOwner,
  WebOwnerInactive,
  type OwnerCapture,
} from './web-owner';
import {
  assertResourceRead,
  issueResourceRead,
  observeResourceRefusal,
  recordResourceRead,
} from './resource-read-authority';

/** `undefined` = latest page; positive int = older-than sequence cursor. */
export type StoryHistoryPageParam = number | undefined;

export async function readStoryHistoryPage(
  capture: OwnerCapture,
  storyId: string,
  before: StoryHistoryPageParam,
  signal?: AbortSignal,
  /** Trusted returned domain 404 only; invoked synchronously before the read error. */
  onRefusal?: () => void,
): Promise<StoryHistory> {
  const query = before === undefined ? '' : `?before=${before}`;
  const response = await webFetch(
    capture,
    `/stories/${storyId}/history${query}`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    if (response.status === 404) onRefusal?.();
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
    queryFn: async ({ client, pageParam, signal }) => {
      const ticket = issueResourceRead(
        client,
        { viewerId, storyId, kind: 'history' },
        capture,
        signal,
      );
      const page = await readStoryHistoryPage(
        capture,
        storyId,
        pageParam,
        signal,
        () => {
          observeResourceRefusal(client, ticket, signal);
        },
      );
      if (!assertResourceRead(client, ticket, signal)) {
        throw new WebOwnerInactive('History read predates the refusal barrier');
      }
      recordResourceRead(client, ticket, {
        input: pageParam ?? null,
        next: page.nextBefore,
      });
      return page;
    },
    initialPageParam: undefined as StoryHistoryPageParam,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    staleTime: STALE.historyOrSettingsMs,
  });
}
