import { queryOptions } from '@tanstack/react-query';
import {
  latestOpeningSchema,
  type OpeningPreview,
} from '@offscreen/story-interface/openings';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export const PENDING_OPENING_REFETCH_MS = 2_000;

export function openingNeedsPendingRefresh(
  preview: OpeningPreview | null | undefined,
): boolean {
  return Boolean(
    preview && (preview.state === 'pending' || preview.state === 'running'),
  );
}

export async function readLatestOpening(
  capture: OwnerCapture,
  draftId: string,
  signal?: AbortSignal,
): Promise<OpeningPreview | null> {
  const response = await webFetch(
    capture,
    `/drafts/${draftId}/openings/latest`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    const error = new Error('Unavailable') as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  const parsed = latestOpeningSchema.parse(await response.json()).preview;
  assertCurrentOwner(capture);
  return parsed;
}

/** Viewer/draft-keyed latest opening. Polls only while pending/running. */
export function openingQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
  draftId: string,
) {
  return queryOptions<OpeningPreview | null>({
    queryKey: queryKeys.draftOpening(viewerId, draftId),
    queryFn: ({ signal }) => readLatestOpening(capture, draftId, signal),
    staleTime: STALE.draftOrListMs,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchIntervalInBackground: false,
    refetchInterval: (query) =>
      openingNeedsPendingRefresh(query.state.data)
        ? PENDING_OPENING_REFETCH_MS
        : false,
  });
}
