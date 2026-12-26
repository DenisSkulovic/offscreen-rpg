import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from '@tanstack/react-query';
import {
  inspectionStepsSchema,
  publishedChangesSchema,
} from '@offscreen/story-play/schemas';
import { problemSchema, requestJson } from '@offscreen/web-http';

/** What all evidence of a story has in common: the stream drops or repeats it together. */
export const evidenceKey = (ownerTag: string, storyId: string) =>
  ['story-workbench', ownerTag, 'evidence', storyId] as const;

/*
 * Every read is audited by the server, so one is sent when the screen or its stream asks, never as
 * an automatic retry, on focus or on reconnect, and nothing stays cached (SWB-23, SWB-43).
 */
const ON_REQUEST_ONLY = {
  retry: false,
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  // Offline a read fails at once: a paused one would be sent at the reconnect.
  networkMode: 'always',
} as const;

/** Every step of the story with what its attempts did, as inspection discloses it (SP-140). */
export function stepsOptions(ownerTag: string, storyId: string) {
  return queryOptions({
    queryKey: [...evidenceKey(ownerTag, storyId), 'steps'],
    queryFn: ({ signal }) =>
      requestJson({
        path: `/api/dev/stories/${encodeURIComponent(storyId)}/steps`,
        ownerTag,
        signal,
        schema: inspectionStepsSchema,
        problemSchema,
      }),
    ...ON_REQUEST_ONLY,
  });
}

/** The Library changes of one published passage, a page at a time (SP-147); without one nothing is read. */
export function changesOptions(
  ownerTag: string,
  storyId: string,
  passage: number | null,
) {
  return infiniteQueryOptions({
    queryKey: [...evidenceKey(ownerTag, storyId), 'changes', passage],
    queryFn:
      passage === null
        ? skipToken
        : ({ pageParam, signal }) =>
            requestJson({
              path: `/api/dev/stories/${encodeURIComponent(storyId)}/passages/${String(passage)}/changes${pageParam ? `?${new URLSearchParams({ cursor: pageParam })}` : ''}`,
              ownerTag,
              signal,
              schema: publishedChangesSchema,
              problemSchema,
            }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    ...ON_REQUEST_ONLY,
  });
}
