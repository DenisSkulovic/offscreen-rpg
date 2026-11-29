import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import {
  campaignSettingsSchema,
  creativeSettingsSchema,
} from '@offscreen/story-interface/campaign';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export const storytellerPresetSchema = z.object({
  id: z.string(),
  name: z.string(),
  creative: creativeSettingsSchema,
});
export type StorytellerPreset = z.infer<typeof storytellerPresetSchema>;

export const settingsHistoryRowSchema = z.object({
  settings: campaignSettingsSchema,
  createdAt: z.string(),
});

async function readJsonArray<T>(
  capture: OwnerCapture,
  url: string,
  itemSchema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T[]> {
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
  const parsed = z.array(itemSchema).parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

export function presetCatalogueQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
) {
  return queryOptions({
    queryKey: queryKeys.catalogue(viewerId, 'storyteller-presets'),
    queryFn: ({ signal }) =>
      readJsonArray(
        capture,
        '/stories/presets/catalogue',
        storytellerPresetSchema,
        signal,
      ),
    staleTime: STALE.catalogueMs,
  });
}

export function ownedPresetsQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
) {
  return queryOptions({
    queryKey: queryKeys.presets(viewerId),
    queryFn: ({ signal }) =>
      readJsonArray(
        capture,
        '/stories/presets',
        storytellerPresetSchema,
        signal,
      ),
    staleTime: STALE.presetsMs,
  });
}

export function settingsHistoryQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
) {
  return queryOptions({
    queryKey: queryKeys.storySettings(viewerId, storyId, 'history'),
    queryFn: ({ signal }) =>
      readJsonArray(
        capture,
        `/stories/${storyId}/settings`,
        settingsHistoryRowSchema,
        signal,
      ),
    staleTime: STALE.historyOrSettingsMs,
    enabled: false,
  });
}
