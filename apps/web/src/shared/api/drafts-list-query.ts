import { infiniteQueryOptions } from '@tanstack/react-query';
import { draftListSchema } from '@offscreen/story-interface/drafts';
import type { Draft } from '@offscreen/story-interface/drafts';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export type DraftsListPageParam = string | null;

export type DraftsListPage = {
  items: Draft[];
  nextCursor: string | null;
};

export async function readDraftsListPage(
  capture: OwnerCapture,
  cursor: DraftsListPageParam,
  signal?: AbortSignal,
): Promise<DraftsListPage> {
  const url =
    cursor === null
      ? '/drafts'
      : `/drafts?cursor=${encodeURIComponent(cursor)}`;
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
  const parsed = draftListSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

/** Viewer-scoped drafts: opaque string `cursor` continuation. */
export function draftsListInfiniteOptions(
  capture: OwnerCapture,
  viewerId: string,
) {
  return infiniteQueryOptions({
    queryKey: queryKeys.draftsList(viewerId),
    queryFn: ({ pageParam, signal }) =>
      readDraftsListPage(capture, pageParam, signal),
    initialPageParam: null as DraftsListPageParam,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: STALE.draftOrListMs,
  });
}
