import { queryOptions } from '@tanstack/react-query';
import {
  historicalSceneSchema,
  type HistoricalScene,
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

/** View-local immutable selection capture; not a query key or owner. */
export type CheckpointSelection = Readonly<{
  passageId: string;
  generation: number;
  isCurrent: () => boolean;
}>;

export async function readHistoricalScene(
  capture: OwnerCapture,
  storyId: string,
  sequence: number,
  signal?: AbortSignal,
  /** Trusted returned domain 404 only; invoked synchronously before the read error. */
  onRefusal?: () => void,
): Promise<HistoricalScene> {
  const response = await webFetch(
    capture,
    `/stories/${storyId}/scenes/${sequence}`,
    signal === undefined ? {} : { signal },
  );
  if (!response.ok) {
    if (response.status === 404) onRefusal?.();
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
  selection?: CheckpointSelection,
) {
  return queryOptions({
    queryKey: queryKeys.storyHistoricalScene(viewerId, storyId, sequence),
    queryFn: async ({ client, signal }) => {
      const ticket = issueResourceRead(
        client,
        { viewerId, storyId, kind: 'checkpoint', sequence },
        capture,
        signal,
      );
      const scene = await readHistoricalScene(
        capture,
        storyId,
        sequence,
        signal,
        () => {
          observeResourceRefusal(client, ticket, signal);
        },
      );
      // Schema already fixes canRespond:false and the hash shape.
      const matches = () =>
        scene.id === storyId &&
        scene.asOfSequence === sequence &&
        scene.canRespond === false &&
        (selection === undefined ||
          (scene.current.id === selection.passageId && selection.isCurrent()));
      if (!matches()) throw new Error('Unavailable');
      if (!assertResourceRead(client, ticket, signal)) {
        throw new WebOwnerInactive(
          'Checkpoint read predates the refusal barrier',
        );
      }
      if (selection !== undefined) {
        if (!matches()) throw new Error('Unavailable');
        recordResourceRead(client, ticket);
      }
      return scene;
    },
    staleTime: STALE.historyOrSettingsMs,
  });
}
