import {
  infiniteQueryOptions,
  queryOptions,
  type QueryState,
} from '@tanstack/react-query';
import { collectionPageSchema } from '@offscreen/document-collections/schemas';
import {
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
} from '@offscreen/story-play/schemas';
import {
  startOfferSchema,
  startStateSchema,
  storyPageSchema,
  type StartInput,
  type StartState,
  type StoryPage,
} from '@offscreen/story-play/schemas';
import { requestJson, type JsonParser } from '@offscreen/web-http';
import {
  readStartPath,
  startOfferPath,
  startPath,
  storyListPath,
} from './paths';
import { retryTransientOnce } from './read-retry';
import {
  acknowledgementSchema,
  devCapabilitiesSchema,
  problemSchema,
} from './wire';

interface Call {
  ownerTag: string;
  signal?: AbortSignal;
  method?: 'GET' | 'POST';
  body?: unknown;
}

function call<T>(
  path: string,
  schema: JsonParser<T>,
  { ownerTag, signal, method, body }: Call,
): Promise<T> {
  return requestJson({
    path,
    ownerTag,
    schema,
    problemSchema,
    ...(method ? { method } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
  });
}

/** The developer controls (DWB). A 404 or any failed read leaves them absent. */
export const devCapabilitiesOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['dev-capabilities', ownerTag],
    queryFn: ({ signal }) =>
      call('/api/dev/capabilities', devCapabilitiesSchema, {
        ownerTag,
        signal,
      }),
    retry: false,
  });

export function fetchStoryPage(
  cursor: string | undefined,
  ownerTag: string,
  signal?: AbortSignal,
): Promise<StoryPage> {
  return call(storyListPath(cursor), storyPageSchema, {
    ownerTag,
    ...(signal ? { signal } : {}),
  });
}

const STALE_TIME_MS = 30_000;

export function storyListQueryOptions(ownerTag: string) {
  return infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'list'],
    queryFn: ({ pageParam, signal }) =>
      fetchStoryPage(pageParam, ownerTag, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next,
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

function catalogueOptions<T>(
  ownerTag: string,
  path: string,
  schema: JsonParser<T>,
) {
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- each path has one fixed schema
  return queryOptions({
    queryKey: ['stories', ownerTag, 'catalogue', path],
    queryFn: ({ signal }) => call(path, schema, { ownerTag, signal }),
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

export const profilesOptions = (ownerTag: string) =>
  catalogueOptions(
    ownerTag,
    '/api/storyteller/profiles?selectable=true',
    catalogueProfilesSchema,
  );
export const templatesOptions = (ownerTag: string) =>
  catalogueOptions(
    ownerTag,
    '/api/starter/templates',
    catalogueTemplatesSchema,
  );

export type ReferenceScope = 'mine' | 'shared';

/** The collections that can be a story reference. */
export function referenceCatalogueOptions(
  ownerTag: string,
  scope: ReferenceScope,
) {
  return infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'references', scope],
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        usableAsStoryReference: 'true',
        scope,
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      return call(`/api/collections?${query}`, collectionPageSchema, {
        ownerTag,
        signal,
      });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

/** The start, sent once by its client key (SP-16); the answer is the start's state. */
export function postStart(
  ownerTag: string,
  input: StartInput,
): Promise<StartState> {
  return call(startPath, startStateSchema, {
    ownerTag,
    method: 'POST',
    body: input,
  });
}

const START_POLL_MS = 500;
const START_POLL_MAX_MS = 15_000;

/** How many times each start had been read when it was last not being started. */
const readsBeforeStart = new WeakMap<object, number>();

/** The delay before the next read of a start; it grows from the start, or from its latest retry. */
function startPollDelay(query: {
  state: QueryState<StartState>;
}): number | false {
  const { data, status, dataUpdateCount } = query.state;
  if (data?.state !== 'being_started') {
    readsBeforeStart.set(query, dataUpdateCount);
    return false;
  }
  if (status === 'error') {
    return false;
  }
  const reads = dataUpdateCount - (readsBeforeStart.get(query) ?? 0);
  return Math.min(START_POLL_MAX_MS, START_POLL_MS * 2 ** reads);
}

export const startStateKey = (ownerTag: string, clientKey: string) =>
  ['stories', ownerTag, 'start', clientKey] as const;

export function readStart(
  ownerTag: string,
  clientKey: string,
  signal?: AbortSignal,
): Promise<StartState> {
  return call(readStartPath(clientKey), startStateSchema, {
    ownerTag,
    ...(signal ? { signal } : {}),
  });
}

/**
 * The state of one start by its client key, read again at backing-off intervals while the server
 * reports it as being started, never in a hidden tab, and not at all once it is final (STW-26).
 */
export function startStateOptions(ownerTag: string, clientKey: string) {
  return queryOptions({
    queryKey: startStateKey(ownerTag, clientKey),
    queryFn: ({ signal }) => readStart(ownerTag, clientKey, signal),
    staleTime: 0,
    retry: false,
    refetchIntervalInBackground: false,
    refetchInterval: startPollDelay,
  });
}

/** What a start would draw at most (SP-200); read before the click. */
export const startOfferOptions = (ownerTag: string, mode: StartInput['mode']) =>
  queryOptions({
    queryKey: ['stories', ownerTag, 'start-offer', mode],
    queryFn: ({ signal }) =>
      call(startOfferPath(mode), startOfferSchema, { ownerTag, signal }),
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });

/** The retry of a failed opening, with the maximum the participant was shown (SP-40). */
export function postRetry(
  ownerTag: string,
  storyId: string,
  { attemptId, maximum }: Readonly<{ attemptId: string; maximum: string }>,
  /** The session scope's, so an ended scope cancels the request (AW-19). */
  signal?: AbortSignal,
) {
  return call(
    `/api/stories/${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/retry`,
    acknowledgementSchema,
    { ownerTag, method: 'POST', body: { maximum }, ...(signal && { signal }) },
  );
}
