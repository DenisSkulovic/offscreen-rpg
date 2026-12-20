import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';
import {
  type Passage,
  passagePageSchema,
  passageSchema,
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/schemas';
import { acknowledgementSchema, problemSchema } from './wire';

interface CallOptions {
  ownerTag: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  signal?: AbortSignal | undefined;
  expectedStatus?: number;
}

function call<T>(
  path: string,
  schema: JsonParser<T>,
  { ownerTag, method, body, signal, expectedStatus }: CallOptions,
): Promise<T> {
  return requestJson({
    path: `/api/stories/${path}`,
    ownerTag,
    schema,
    problemSchema,
    ...(method ? { method } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
    ...(expectedStatus !== undefined ? { expectedStatus } : {}),
  });
}

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
function retryTransient(failures: number, error: Error): boolean {
  return failures < 1 && isTransient(error);
}

function isTransient(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  // A lost connection or deadline, unless the server had already refused (4xx).
  const refused = error.status >= 400 && error.status < 500;
  const lost =
    (error.code === 'transport' || error.code === 'timeout') && !refused;
  const serverFailure = error.status >= 500 && error.code !== 'invalid_problem';
  return lost || serverFailure;
}

const segment = encodeURIComponent;

export const storyKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'view'] as const,
  passages: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'passages'] as const,
  /** Outlives the story snapshot, so it sits outside the `story` prefix. */
  refusal: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story-refusal', storyId] as const,
};

const REFUSED = { kind: 'refused' } as const;
export type Refused = typeof REFUSED;
export type StorySnapshot = { kind: 'story'; view: StoryView } | Refused;

const isRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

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
function refuseStory(client: QueryClient, ownerTag: string, storyId: string) {
  const marker = storyKeys.refusal(ownerTag, storyId);
  client.setQueryDefaults(marker, { gcTime: Infinity });
  client.setQueryData(marker, true);
  client.setQueryData<StorySnapshot>(
    storyKeys.story(ownerTag, storyId),
    REFUSED,
  );
  client.removeQueries({
    queryKey: storyKeys.passages(ownerTag, storyId),
  });
}

/*
 * Ordering is Query's own: a newer read cancels the older one, and a cancelled `queryFn`
 * has no side effect, even if the transport answered anyway.
 */
export function storyViewOptions(
  ownerTag: string,
  storyId: string,
  initial?: StoryView,
) {
  return queryOptions({
    queryKey: storyKeys.story(ownerTag, storyId),
    queryFn: async ({ client, signal }): Promise<StorySnapshot> => {
      let view: StoryView;
      try {
        view = await call(segment(storyId), storyViewSchema, {
          ownerTag,
          signal,
        });
      } catch (error) {
        signal.throwIfAborted();
        if (!isRefusal(error)) {
          throw error;
        }
        refuseStory(client, ownerTag, storyId);
        return REFUSED;
      }
      signal.throwIfAborted();
      client.removeQueries({
        queryKey: storyKeys.refusal(ownerTag, storyId),
      });
      return { kind: 'story', view };
    },
    ...(initial && {
      initialData: { kind: 'story', view: initial },
    }),
    staleTime: 30_000,
    retry: retryTransient,
  });
}

/** A history read; a refusal of the story cancels it. */
async function readHistory<T>(
  client: QueryClient,
  signal: AbortSignal,
  ownerTag: string,
  storyId: string,
  read: () => Promise<T>,
  /** A missing single passage says nothing about the story itself. */
  refusesStory = true,
): Promise<T | Refused> {
  try {
    const result = await read();
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (!isRefusal(error)) {
      throw error;
    }
    if (refusesStory) {
      // A story read already under way predates this refusal.
      await client.cancelQueries({
        queryKey: storyKeys.story(ownerTag, storyId),
      });
      refuseStory(client, ownerTag, storyId);
    }
    return REFUSED;
  }
}

export type PassagePage =
  | {
      kind: 'page';
      items: z.infer<typeof passagePageSchema>['items'];
      next?: string | undefined;
    }
  | Refused;

/** Newest first; `before` is the server's cursor. */
export function passagePagesOptions(ownerTag: string, storyId: string) {
  return infiniteQueryOptions({
    queryKey: storyKeys.passages(ownerTag, storyId),
    queryFn: ({ client, signal, pageParam }): Promise<PassagePage> =>
      readHistory(client, signal, ownerTag, storyId, async () => {
        const query = pageParam ? `?before=${segment(pageParam)}` : '';
        const page = await call(
          `${segment(storyId)}/passages${query}`,
          passagePageSchema,
          { ownerTag, signal },
        );
        return { kind: 'page' as const, ...page };
      }),
    initialPageParam: '',
    getNextPageParam: (last) => (last.kind === 'page' ? last.next : undefined),
    staleTime: 30_000,
    retry: retryTransient,
  });
}

export type PassageRead = { kind: 'passage'; passage: Passage } | Refused;

export function passageOptions(
  ownerTag: string,
  storyId: string,
  number: number,
) {
  return queryOptions({
    queryKey: [...storyKeys.passages(ownerTag, storyId), number],
    queryFn: ({ client, signal }) =>
      readHistory(
        client,
        signal,
        ownerTag,
        storyId,
        async () => ({
          kind: 'passage' as const,
          passage: await call(
            `${segment(storyId)}/passages/${String(number)}`,
            passageSchema,
            { ownerTag, signal },
          ),
        }),
        false,
      ),
    staleTime: 30_000,
    retry: retryTransient,
  });
}

/** The body of a command: the passage and option it names, or the attempt, and the maximum. */
export type CommandBody =
  | { kind: 'choose'; passage: number; option: number; maximum: string }
  | { kind: 'retry'; attemptId: string; maximum: string };

/** A command is sent once; its 202 body is only an acknowledgement. */
export function postCommand(
  ownerTag: string,
  storyId: string,
  command: CommandBody,
) {
  const path =
    command.kind === 'choose'
      ? `${segment(storyId)}/passages/${String(command.passage)}/choice`
      : `${segment(storyId)}/attempts/${segment(command.attemptId)}/retry`;
  const body =
    command.kind === 'choose'
      ? { option: command.option, maximum: command.maximum }
      : { maximum: command.maximum };
  return call(path, acknowledgementSchema, {
    ownerTag,
    method: 'POST',
    body,
    expectedStatus: 202,
  });
}

/**
 * Whether this deployment serves the story's archive at this passage. Any refusal, including
 * the 404 of a deployment without the routes, means no link. Asked again after a new passage.
 */
export function archiveAvailableOptions(
  ownerTag: string,
  storyId: string,
  passage: number | null,
) {
  return queryOptions({
    queryKey: [ownerTag, 'story', storyId, 'archive', passage],
    queryFn: async ({ signal }) => {
      await call(
        `${segment(storyId)}/passages/${String(passage)}/library`,
        z.unknown() as JsonParser<unknown>,
        { ownerTag, signal },
      );
      return true;
    },
    enabled: passage !== null,
    retry: false,
    staleTime: Infinity,
  });
}
