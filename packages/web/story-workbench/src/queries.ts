import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  attemptEventsPageSchema,
  attemptExpensePageSchema,
  problemSchema,
  publicationChangesPageSchema,
  workbenchSchema,
} from '@offscreen/story-play/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';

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

function get<T>(
  path: string,
  schema: JsonParser<T>,
  ownerTag: string,
  signal: AbortSignal,
): Promise<T> {
  return requestJson({
    path: `/api/dev/stories/${path}`,
    ownerTag,
    signal,
    schema,
    problemSchema,
  });
}

/** The `dev` tier never shares a key with a player read. */
export const devKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'dev', storyId] as const,
};

const PRIVATE = {
  retry: false,
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
} as const;

/** Without `attempt` the server selects the latest one. */
export function workbenchOptions(
  ownerTag: string,
  storyId: string,
  attempt: string | undefined,
) {
  return queryOptions({
    queryKey: [
      ...devKeys.story(ownerTag, storyId),
      'workbench',
      attempt ?? 'latest',
    ],
    queryFn: ({ signal }) => {
      const search = attempt ? `?${new URLSearchParams({ attempt })}` : '';
      return get(
        `${encodeURIComponent(storyId)}/workbench${search}`,
        workbenchSchema,
        ownerTag,
        signal,
      );
    },
    ...PRIVATE,
  });
}

export function attemptEventsOptions(
  ownerTag: string,
  storyId: string,
  attemptId: string,
) {
  return infiniteQueryOptions({
    queryKey: [...devKeys.story(ownerTag, storyId), 'events', attemptId],
    queryFn: ({ pageParam, signal }) => {
      const search = pageParam
        ? `?${new URLSearchParams({ after: pageParam })}`
        : '';
      return get(
        `${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/events${search}`,
        attemptEventsPageSchema,
        ownerTag,
        signal,
      );
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.more ? last.cursor : undefined),
    ...PRIVATE,
  });
}

/** The committed changes of one publication, a page at a time. */
export function publicationChangesOptions(
  ownerTag: string,
  storyId: string,
  publicationId: string,
) {
  return infiniteQueryOptions({
    queryKey: [
      ...devKeys.story(ownerTag, storyId),
      'publication-changes',
      publicationId,
    ],
    queryFn: ({ pageParam, signal }) => {
      const search = pageParam
        ? `?${new URLSearchParams({ after: pageParam })}`
        : '';
      return get(
        `${encodeURIComponent(storyId)}/publications/${encodeURIComponent(publicationId)}/changes${search}`,
        publicationChangesPageSchema,
        ownerTag,
        signal,
      );
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.state === 'available' ? (last.nextCursor ?? undefined) : undefined,
    ...PRIVATE,
  });
}

/** The recorded expense of one attempt, a page of dispatches at a time. */
export function attemptUsageOptions(
  ownerTag: string,
  storyId: string,
  attemptId: string,
) {
  return infiniteQueryOptions({
    queryKey: [...devKeys.story(ownerTag, storyId), 'usage', attemptId],
    queryFn: ({ pageParam, signal }) => {
      const search = pageParam
        ? `?${new URLSearchParams({ after: pageParam })}`
        : '';
      return get(
        `${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/usage${search}`,
        attemptExpensePageSchema,
        ownerTag,
        signal,
      );
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.state === 'available' ? (last.nextCursor ?? undefined) : undefined,
    ...PRIVATE,
  });
}
