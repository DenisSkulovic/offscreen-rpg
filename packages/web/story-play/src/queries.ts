import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  skipToken,
} from '@tanstack/react-query';
import { z } from 'zod';
import {
  type JsonParser,
  problemSchema,
  requestJson,
} from '@offscreen/web-http';
import {
  type Passage,
  passagePageSchema,
  passageSchema,
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/schemas';
import { passagePollDelay } from './poll-delay';
import { isStoryRefusal } from './refusals';
import { acknowledgementSchema } from './wire';

export const storyPath = (storyId: string) =>
  `/api/stories/${encodeURIComponent(storyId)}`;

const passagePath = (storyId: string, passage: number) =>
  `${storyPath(storyId)}/passages/${String(passage)}`;

/** One read, for whoever sends it: the browser, or the server with the participant's cookie. */
export const readRequest = <T>(
  ownerTag: string,
  path: string,
  schema: JsonParser<T>,
) => ({ path, ownerTag, schema, problemSchema });

export const REFUSED = { kind: 'refused' } as const;
type Refused = typeof REFUSED;

export type StorySnapshot =
  | {
      kind: 'story';
      view: StoryView;
      /** The page was rendered with it; the browser itself has not read the story yet. */
      rendered?: true;
    }
  | Refused;
export type PassageRead = { kind: 'passage'; passage: Passage } | Refused;
export type PassagePage =
  ({ kind: 'page' } & z.infer<typeof passagePageSchema>) | Refused;

/** What a story's passage reads, the pages and the single ones, have in common. */
export const passagesKey = (ownerTag: string, storyId: string) =>
  ['story-play', ownerTag, 'passages', storyId] as const;

/** Whether the browser was refused the story and has not read it since; nothing reads this. */
export const storyRefusalOptions = (ownerTag: string, storyId: string) =>
  queryOptions<boolean>({
    queryKey: ['story-play', ownerTag, 'refusal', storyId],
    queryFn: skipToken,
    gcTime: Infinity,
  });

/** Outlives the story's own entry: a page shown again as first rendered may come at any time (SPW-62). */
function markRefusal(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
  refused: boolean,
): void {
  const { queryKey } = storyRefusalOptions(ownerTag, storyId);
  // Written data takes its lifetime from the key's defaults, not from the options of a reader.
  client.setQueryDefaults(queryKey, { gcTime: Infinity });
  client.setQueryData(queryKey, refused);
}

/** Below the story view's key: whatever has the view read again has the prompts read again. */
export const storyPromptsKey = (ownerTag: string, storyId: string) =>
  [...storyViewOptions(ownerTag, storyId).queryKey, 'prompts'] as const;

/** A refused story leaves nothing of itself. Removing its passages also cancels their reads. */
function refuseStory(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
): void {
  markRefusal(client, ownerTag, storyId, true);
  client.setQueryData(storyViewOptions(ownerTag, storyId).queryKey, REFUSED);
  client.removeQueries({ queryKey: passagesKey(ownerTag, storyId) });
  client.removeQueries({ queryKey: storyPromptsKey(ownerTag, storyId) });
}

// Ordering is Query's own: a newer read cancels the older one, and a cancelled read has no side
// effect, even if the transport answered anyway.
async function readOrRefused<T>(
  signal: AbortSignal,
  read: () => Promise<T>,
  onRefusal: () => void | Promise<void> = () => undefined,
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
    await onRefusal();
    return REFUSED;
  }
}

export const storyViewRequest = (ownerTag: string, storyId: string) =>
  readRequest(ownerTag, storyPath(storyId), storyViewSchema);

export const storyViewOptions = (ownerTag: string, storyId: string) =>
  queryOptions({
    queryKey: ['story-play', ownerTag, 'view', storyId],
    queryFn: ({ client, signal }): Promise<StorySnapshot> =>
      readOrRefused(
        signal,
        async () => {
          const view = await requestJson({
            ...storyViewRequest(ownerTag, storyId),
            signal,
          });
          signal.throwIfAborted();
          markRefusal(client, ownerTag, storyId, false);
          return { kind: 'story', view };
        },
        () => {
          refuseStory(client, ownerTag, storyId);
        },
      ),
    // The change stream reads it as soon as it opens, so a rendered view needs no read before that.
    // A refusal is asked again at each visit, since access may have returned.
    refetchOnMount: ({ state: { data } }) =>
      data?.kind === 'refused' ? 'always' : !data?.rendered,
  });

/** Newest first. */
export const passagePagesOptions = (ownerTag: string, storyId: string) =>
  infiniteQueryOptions({
    queryKey: passagesKey(ownerTag, storyId),
    queryFn: ({ client, signal, pageParam }): Promise<PassagePage> =>
      readOrRefused(
        signal,
        async () => {
          const query = pageParam
            ? `?cursor=${encodeURIComponent(pageParam)}`
            : '';
          const path = `${storyPath(storyId)}/passages${query}`;
          const page = await requestJson({
            ...readRequest(ownerTag, path, passagePageSchema),
            signal,
          });
          return { kind: 'page', ...page };
        },
        async () => {
          // A story read already under way predates this refusal.
          const { queryKey } = storyViewOptions(ownerTag, storyId);
          await client.cancelQueries({ queryKey });
          refuseStory(client, ownerTag, storyId);
        },
      ),
    initialPageParam: '',
    getNextPageParam: (last) => (last.kind === 'page' ? last.next : undefined),
  });

/** One passage; without a number nothing is read. A missing one says nothing about the story. */
export const passageOptions = (
  ownerTag: string,
  storyId: string,
  number: number | null,
) =>
  queryOptions({
    queryKey: [...passagesKey(ownerTag, storyId), number],
    queryFn:
      number === null
        ? skipToken
        : ({ signal }): Promise<PassageRead> =>
            readOrRefused(signal, async () => ({
              kind: 'passage',
              passage: await requestJson({
                ...readRequest(
                  ownerTag,
                  passagePath(storyId, number),
                  passageSchema,
                ),
                signal,
              }),
            })),
    refetchInterval: passagePollDelay,
  });

/**
 * Whether this deployment serves the story's archive at this passage. Any refusal, including
 * the 404 of a deployment without the routes, means no link. Asked again after a new passage.
 */
export const archiveAvailableOptions = (
  ownerTag: string,
  storyId: string,
  passage: number | null,
) =>
  queryOptions({
    queryKey: ['story-play', ownerTag, 'archive', storyId, passage],
    queryFn:
      passage === null
        ? skipToken
        : async ({ signal }) => {
            await requestJson({
              ...readRequest(
                ownerTag,
                `${passagePath(storyId, passage)}/library`,
                z.unknown() as JsonParser<unknown>,
              ),
              signal,
            });
            return true;
          },
    // One question for each passage; without an answer the link stays away (SPW-4).
    retry: false,
    staleTime: Infinity,
  });

/** The body of a paid command: what it names and the maximum. */
export type CommandBody =
  | { kind: 'choose'; passage: number; option: number; maximum: string }
  | { kind: 'retry'; attemptId: string; maximum: string }
  | { kind: 'setup'; stepId: string; maximum: string }
  | { kind: 'begin'; setup: number; maximum: string };

// A command is sent once; its 202 body is only an acknowledgement.
const sendRequest = (ownerTag: string, path: string, body: object) => ({
  ...readRequest(ownerTag, path, acknowledgementSchema),
  method: 'POST' as const,
  body,
  expectedStatus: 202,
});

function commandPath(storyId: string, command: CommandBody) {
  const story = storyPath(storyId);
  switch (command.kind) {
    case 'choose':
      return `${passagePath(storyId, command.passage)}/choice`;
    case 'retry':
      return `${story}/attempts/${encodeURIComponent(command.attemptId)}/retry`;
    case 'setup':
      return `${story}/steps/${encodeURIComponent(command.stepId)}/setup`;
    case 'begin':
      return `${story}/setups/${String(command.setup)}/first-passage`;
  }
}

export function postCommand(
  ownerTag: string,
  storyId: string,
  command: CommandBody,
) {
  const { maximum } = command;
  const body =
    command.kind === 'choose'
      ? { option: command.option, maximum }
      : { maximum };
  return requestJson(
    sendRequest(ownerTag, commandPath(storyId, command), body),
  );
}

const illustrationPath = (storyId: string, passage: number) =>
  `${passagePath(storyId, passage)}/illustration`;

/** Where the stored image is read (SPW-83); an `<img>` sends no header, so the owner tag is `?owner=`. */
export const illustrationImagePath = (
  ownerTag: string,
  storyId: string,
  passage: number,
) =>
  `${illustrationPath(storyId, passage)}?owner=${encodeURIComponent(ownerTag)}`;

/** Asks for the illustration of a passage with the maximum reported; asking again returns the live one. */
export const postIllustration = ({
  ownerTag,
  storyId,
  passage,
  maximum,
  signal,
}: {
  ownerTag: string;
  storyId: string;
  passage: number;
  maximum: string;
  /** Aborted when the session scope ends. */
  signal?: AbortSignal | undefined;
}) =>
  requestJson({
    ...sendRequest(ownerTag, illustrationPath(storyId, passage), { maximum }),
    ...(signal && { signal }),
  });
