import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  collectionDocumentPageSchema,
  collectionDocumentSchema,
  collectionPageSchema,
  type DocumentSummaryDto,
} from '@offscreen/document-collections/schemas';
import { renamedStorySchema } from '@offscreen/stories/schemas';
import {
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
  startOfferSchema,
  startStateSchema,
  storyPageSchema,
  type StartInput,
} from '@offscreen/story-play/schemas';
import {
  type JsonParser,
  problemSchema,
  requestJson,
} from '@offscreen/web-http';
import type { EditionRef } from './start.types';
import { readOfferRefusal } from './refusals';
import { listPollDelay, startPollDelay } from './start-poll';
import { acknowledgementSchema, devCapabilitiesSchema } from './wire';

const STORIES_PATH = '/api/stories';

const request = <T>(ownerTag: string, path: string, schema: JsonParser<T>) => ({
  path,
  ownerTag,
  schema,
  problemSchema,
});

/** One page of the stories, for whoever asks: the browser, or the server with the participant's cookie. */
export const storyPageRequest = (ownerTag: string, cursor?: string) =>
  request(
    ownerTag,
    cursor
      ? `${STORIES_PATH}?${new URLSearchParams({ cursor })}`
      : STORIES_PATH,
    storyPageSchema,
  );

export const storyListOptions = (ownerTag: string) =>
  infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'list'],
    queryFn: ({ pageParam, signal }) =>
      requestJson({ ...storyPageRequest(ownerTag, pageParam), signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    // Its stories move while it is looked at, and nothing tells of it (STW-140).
    refetchInterval: listPollDelay,
  });

/** The developer controls (DWB). A 404 or any failed read leaves them absent. */
export const devCapabilitiesOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'dev-capabilities'],
    queryFn: ({ signal }) =>
      requestJson({
        ...request(ownerTag, '/api/dev/capabilities', devCapabilitiesSchema),
        signal,
      }),
    // An extra for developers: without an answer it stays away, and nobody waits for it.
    retry: false,
  });

export const profilesOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'profiles'],
    queryFn: ({ signal }) =>
      requestJson({
        ...request(
          ownerTag,
          '/api/storyteller/profiles?selectable=true',
          catalogueProfilesSchema,
        ),
        signal,
      }),
  });

export const presetsOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'presets'],
    queryFn: ({ signal }) =>
      requestJson({
        ...request(
          ownerTag,
          '/api/starter/templates',
          catalogueTemplatesSchema,
        ),
        signal,
      }),
  });

export type ReferenceScope = 'mine' | 'shared';

/** The collections that can be a story reference. */
export const referenceCatalogueOptions = (
  ownerTag: string,
  scope: ReferenceScope,
) =>
  infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'references', scope],
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        usableAsStoryReference: 'true',
        scope,
        ...(pageParam && { cursor: pageParam }),
      });
      return requestJson({
        ...request(ownerTag, `/api/collections?${query}`, collectionPageSchema),
        signal,
      });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });

const editionPath = ({ collectionId, edition }: EditionRef) =>
  `/api/collections/${encodeURIComponent(collectionId)}/editions/${String(edition)}/documents`;

/* Read once while shown and kept no longer (STW-132), so the next look finds what is gone. */
const LOOKED_INTO = { staleTime: 'static', gcTime: 0 } as const;

/** The documents of one edition, a page at a time. */
export const collectionDocumentsOptions = (ownerTag: string, ref: EditionRef) =>
  infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'collection', ref],
    queryFn: ({ pageParam, signal }) =>
      requestJson({
        ...request(
          ownerTag,
          pageParam
            ? `${editionPath(ref)}?${new URLSearchParams({ cursor: pageParam })}`
            : editionPath(ref),
          collectionDocumentPageSchema,
        ),
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...LOOKED_INTO,
  });

/** The text of one version, a range at a time, continued where the last one ended. */
export const collectionDocumentOptions = (
  ownerTag: string,
  ref: EditionRef,
  { documentId, versionId }: DocumentSummaryDto,
) =>
  infiniteQueryOptions({
    queryKey: [
      'stories',
      ownerTag,
      'collection-document',
      ref,
      documentId,
      versionId,
    ],
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        versionId,
        ...(pageParam !== undefined && { start: String(pageParam) }),
      });
      return requestJson({
        ...request(
          ownerTag,
          `${editionPath(ref)}/${encodeURIComponent(documentId)}?${query}`,
          collectionDocumentSchema,
        ),
        signal,
      });
    },
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextStart,
    ...LOOKED_INTO,
  });

/**
 * Whether a start in the mode is offered (SP-200), read before the click. A refusal for money is
 * an answer: the mode is offered, and nothing can be started in it now (STW-142).
 */
export const startOfferOptions = (ownerTag: string, mode: StartInput['mode']) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'start-offer', mode],
    queryFn: async ({ signal }) => {
      try {
        await requestJson({
          ...request(
            ownerTag,
            `${STORIES_PATH}/start-offer?${new URLSearchParams({ mode })}`,
            startOfferSchema,
          ),
          signal,
        });
        return { refusal: null };
      } catch (error) {
        const refusal = readOfferRefusal(error);
        if (refusal === null) {
          throw error;
        }
        return { refusal };
      }
    },
    // A pause is lifted and an allowance given elsewhere, so every return reads it (STW-143).
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });

/**
 * The state of one start by its client key, read again at backing-off intervals while the server
 * reports it as being started, never in a hidden tab, and not at all once it is final (STW-26).
 */
export const startStateOptions = (ownerTag: string, clientKey: string) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'start', clientKey],
    queryFn: ({ signal }) =>
      requestJson({
        ...request(
          ownerTag,
          `${STORIES_PATH}/starts/${encodeURIComponent(clientKey)}`,
          startStateSchema,
        ),
        signal,
      }),
    // A start moves while it is watched; a failed read is followed at the next interval (STW-82).
    staleTime: 0,
    retry: false,
    // Without a connection it fails at once instead of waiting for one (STW-90).
    networkMode: 'always',
    refetchOnReconnect: true,
    refetchIntervalInBackground: false,
    refetchInterval: startPollDelay,
  });

/** Names the sending of a start, so that a page other than New Story finds what became of it. */
export const startMutationKey = (ownerTag: string) =>
  ['stories', ownerTag, 'send-start'] as const;

/** The start, sent once by its client key (SP-16); the answer is the start's state. */
export const postStart = (ownerTag: string, input: StartInput) =>
  requestJson({
    ...request(ownerTag, STORIES_PATH, startStateSchema),
    method: 'POST',
    body: input,
    expectedStatus: 202,
  });

/** The attempt that failed and may be tried again. */
export interface OfferedRetry {
  attemptId: string;
}

/** The retry of a failed opening (SP-40). */
export const postRetry = (
  ownerTag: string,
  storyId: string,
  { attemptId }: OfferedRetry,
  /** Aborted when the session scope ends (AW-19). */
  signal?: AbortSignal,
) =>
  requestJson({
    ...request(
      ownerTag,
      `${STORIES_PATH}/${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/retry`,
      acknowledgementSchema,
    ),
    method: 'POST',
    expectedStatus: 202,
    ...(signal && { signal }),
  });

/** The new name of a story, with the one it replaces (API-119). */
export const putStoryName = (
  ownerTag: string,
  storyId: string,
  body: { name: string; replaces: string },
  /** Aborted when the session scope ends. */
  signal?: AbortSignal,
) =>
  requestJson({
    ...request(
      ownerTag,
      `${STORIES_PATH}/${encodeURIComponent(storyId)}/name`,
      renamedStorySchema,
    ),
    method: 'PUT',
    body,
    ...(signal && { signal }),
  });
