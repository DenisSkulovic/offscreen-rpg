import {
  infiniteQueryOptions,
  queryOptions,
  type QueryState,
} from '@tanstack/react-query';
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
  type StartState,
} from '@offscreen/story-play/schemas';
import {
  type JsonParser,
  requestJson,
  retryTransientOnce,
} from '@offscreen/web-http';
import type { EditionRef } from './start.types';
import {
  acknowledgementSchema,
  devCapabilitiesSchema,
  problemSchema,
} from './wire';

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

/** What a start would draw at most (SP-200); read before the click. */
export const startOfferOptions = (ownerTag: string, mode: StartInput['mode']) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'start-offer', mode],
    queryFn: ({ signal }) =>
      requestJson({
        ...request(
          ownerTag,
          `${STORIES_PATH}/start-offer?${new URLSearchParams({ mode })}`,
          startOfferSchema,
        ),
        signal,
      }),
  });

const START_POLL_MS = 500;
const START_POLL_MAX_MS = 15_000;

/** Whether a failed read of a start is followed by another (STW-82). */
export const isPassingFailure = (error: Error | null) =>
  retryTransientOnce(0, error);

/** How many times each start had been read when it was last not being started. */
const readsBeforeStart = new WeakMap<object, number>();

/** The delay before the next read of a start; it grows from the start, or from its latest retry. */
function startPollDelay(query: {
  state: QueryState<StartState>;
}): number | false {
  const { data, status, error, dataUpdateCount, errorUpdateCount } =
    query.state;
  const answered = dataUpdateCount + errorUpdateCount;
  if (status === 'error') {
    if (!isPassingFailure(error)) {
      return false;
    }
  } else if (data?.state !== 'being_started') {
    // A read under way with nothing answered yet says nothing, so the intervals go on growing.
    if (data) {
      readsBeforeStart.set(query, answered);
    }
    return false;
  }
  const reads = answered - (readsBeforeStart.get(query) ?? 0);
  return Math.min(START_POLL_MAX_MS, START_POLL_MS * 2 ** reads);
}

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

/** The attempt that failed, and the maximum the server reported for writing it again. */
export interface OfferedRetry {
  attemptId: string;
  maximum: string;
}

/** The retry of a failed opening (SP-40). */
export const postRetry = (
  ownerTag: string,
  storyId: string,
  { attemptId, maximum }: OfferedRetry,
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
    body: { maximum },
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
