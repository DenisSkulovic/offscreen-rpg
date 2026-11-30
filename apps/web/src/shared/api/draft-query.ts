import { queryOptions } from '@tanstack/react-query';
import { draftSchema } from '@offscreen/story-interface/drafts';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export async function readDraft(
  capture: OwnerCapture,
  draftId: string,
  signal?: AbortSignal,
) {
  const response = await webFetch(
    capture,
    `/drafts/${draftId}`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    const error = new Error('Unavailable') as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  const parsed = draftSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

/** Viewer-scoped draft Query. Editor does not auto-reset RHF from background reads. */
export function draftQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
  draftId: string,
) {
  return queryOptions({
    queryKey: queryKeys.draft(viewerId, draftId),
    queryFn: ({ signal }) => readDraft(capture, draftId, signal),
    staleTime: STALE.draftOrListMs,
    refetchOnWindowFocus: false,
  });
}
