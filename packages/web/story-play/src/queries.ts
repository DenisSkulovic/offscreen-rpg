import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import {
  problemSchema,
  requestJson,
  type JsonParser,
} from '@offscreen/web-http';
import {
  type Passage,
  passagePageSchema,
  passageSchema,
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/schemas';
import { retryTransient } from './read-retry';
import { isStoryRefusal } from './refusals';
import { storyKeys } from './story-keys';
import {
  cancelAndRefuseStory,
  readHistory,
  REFUSED,
  type Refused,
  refuseStory,
} from './story-refusal';
import { acknowledgementSchema } from './wire';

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

const segment = encodeURIComponent;

export type StorySnapshot = { kind: 'story'; view: StoryView } | Refused;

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
        if (!isStoryRefusal(error)) {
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

export type PassagePage =
  | {
      kind: 'page';
      items: z.infer<typeof passagePageSchema>['items'];
      next?: string | undefined;
    }
  | Refused;

/** Newest first. */
export function passagePagesOptions(ownerTag: string, storyId: string) {
  return infiniteQueryOptions({
    queryKey: storyKeys.passages(ownerTag, storyId),
    queryFn: ({ client, signal, pageParam }): Promise<PassagePage> =>
      readHistory(
        signal,
        async () => {
          const query = pageParam ? `?cursor=${segment(pageParam)}` : '';
          const page = await call(
            `${segment(storyId)}/passages${query}`,
            passagePageSchema,
            { ownerTag, signal },
          );
          return { kind: 'page' as const, ...page };
        },
        () => cancelAndRefuseStory(client, ownerTag, storyId),
      ),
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
    queryFn: ({ signal }) =>
      readHistory(signal, async () => ({
        kind: 'passage' as const,
        passage: await call(
          `${segment(storyId)}/passages/${String(number)}`,
          passageSchema,
          { ownerTag, signal },
        ),
      })),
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
