import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  inspectionStepsSchema,
  publishedChangesSchema,
} from '@offscreen/story-play/renewal/schemas';
import { problemSchema } from '@offscreen/story-play/renewal/schemas';
import { ApiError, requestJson } from '@offscreen/web-http';

/**
 * A callback that starts a read. TanStack Query records the outcome in the query state and does
 * not reject these promises, so there is nothing left to handle here.
 */
export const startRead = (read: () => Promise<unknown>) => (): void => {
  read().catch(() => undefined);
};

/** The grant is gone or never existed: nothing read under it may stay on screen. */
export const isConcealed = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/** The `dev` tier never shares a key with a player read. */
export const devKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'dev', storyId] as const,
};

/** Every step of the story with what its attempts did, as inspection discloses it (SP-140). */
export function stepsOptions(ownerTag: string, storyId: string) {
  return queryOptions({
    queryKey: [...devKeys.story(ownerTag, storyId), 'steps'],
    queryFn: ({ signal }) =>
      requestJson({
        path: `/api/dev/stories/${encodeURIComponent(storyId)}/steps`,
        ownerTag,
        signal,
        schema: inspectionStepsSchema,
        problemSchema,
      }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** The Library changes of one published passage, a page at a time (SP-147). */
export function changesOptions(
  ownerTag: string,
  storyId: string,
  passage: number,
) {
  return infiniteQueryOptions({
    queryKey: [...devKeys.story(ownerTag, storyId), 'changes', passage],
    queryFn: ({ pageParam, signal }) =>
      requestJson({
        path: `/api/dev/stories/${encodeURIComponent(storyId)}/passages/${String(passage)}/changes${pageParam ? `?${new URLSearchParams({ cursor: pageParam })}` : ''}`,
        ownerTag,
        signal,
        schema: publishedChangesSchema,
        problemSchema,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}
