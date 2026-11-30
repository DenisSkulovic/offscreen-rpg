import { queryOptions } from '@tanstack/react-query';
import {
  historicalSceneSchema,
  type HistoricalScene,
} from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export async function readHistoricalScene(
  capture: OwnerCapture,
  storyId: string,
  sequence: number,
  signal?: AbortSignal,
): Promise<HistoricalScene> {
  const response = await webFetch(
    capture,
    `/stories/${storyId}/scenes/${sequence}`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    const error = new Error('Unavailable') as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  const parsed = historicalSceneSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

/** Disjoint from the live snapshot key. Historic offers are not commands. */
export function storyHistoricalSceneOptions(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
  sequence: number,
) {
  return queryOptions({
    queryKey: queryKeys.storyHistoricalScene(viewerId, storyId, sequence),
    queryFn: ({ signal }) =>
      readHistoricalScene(capture, storyId, sequence, signal),
    staleTime: STALE.historyOrSettingsMs,
  });
}
