import type { QueryClient } from '@tanstack/react-query';
import { isStoryRefusal } from './refusals';
import { storyKeys } from './story-keys';

export const REFUSED = { kind: 'refused' } as const;
export type Refused = typeof REFUSED;

/**
 * Whether this session has been refused the story and has not read it since. A server
 * snapshot rendered before the refusal must then not be used as initial data.
 */
export function isStoryRefused(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
): boolean {
  return client.getQueryData(storyKeys.refusal(ownerTag, storyId)) === true;
}

/**
 * Root refusal dominates its descendants. Removing the history entries also cancels their
 * reads, so Query discards whatever they answer later. Only the bare marker is retained for
 * the life of the cache; story content keeps the normal lifetime.
 */
export function refuseStory(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
) {
  const marker = storyKeys.refusal(ownerTag, storyId);
  client.setQueryDefaults(marker, { gcTime: Infinity });
  client.setQueryData(marker, true);
  client.setQueryData<Refused>(storyKeys.story(ownerTag, storyId), REFUSED);
  client.removeQueries({
    queryKey: storyKeys.passages(ownerTag, storyId),
  });
}

/** A refusal learnt from the history: a story read already under way predates it. */
export async function cancelAndRefuseStory(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
) {
  await client.cancelQueries({
    queryKey: storyKeys.story(ownerTag, storyId),
  });
  refuseStory(client, ownerTag, storyId);
}

/**
 * A history read that answers refused when the story is. `onRefusal` is what that refusal
 * does to the cache; a missing single passage says nothing about the story, so it gives none.
 */
export async function readHistory<T>(
  signal: AbortSignal,
  read: () => Promise<T>,
  onRefusal?: () => Promise<void>,
): Promise<T | Refused> {
  try {
    const result = await read();
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (!isStoryRefusal(error)) {
      throw error;
    }
    await onRefusal?.();
    return REFUSED;
  }
}
