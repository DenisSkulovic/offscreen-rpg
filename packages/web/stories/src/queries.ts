import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { collectionPageSchema } from '@offscreen/document-collections/schemas';
import {
  catalogueExperiencesSchema,
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
} from '@offscreen/story-play/renewal/schemas';
import {
  startOfferSchema,
  startStateSchema,
  storyPageSchema,
  type StartInput,
  type StartState,
  type StoryPage,
} from '@offscreen/story-play/renewal/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';
import {
  readStartPath,
  startOfferPath,
  startPath,
  storyListPath,
} from './paths';
import { acknowledgementSchema, problemSchema } from './wire';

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

function flagOf(value: unknown, key: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, key) === true
  );
}

const devCapabilitiesSchema = {
  safeParse: (value: unknown) => ({
    success: true as const,
    data: {
      inspect: flagOf(value, 'inspect'),
      hold: flagOf(value, 'hold'),
    },
  }),
};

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

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
function retryTransientOnce(failureCount: number, error: Error): boolean {
  return failureCount < 1 && isTransient(error);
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
export const experiencesOptions = (ownerTag: string) =>
  catalogueOptions(
    ownerTag,
    '/api/starter/experiences',
    catalogueExperiencesSchema,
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

/** A 4xx answer is the server's refusal, named by its code; anything else is not. */
export function refusalCode(error: unknown): string | null {
  return error instanceof ApiError && error.status >= 400 && error.status < 500
    ? error.code
    : null;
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

const START_POLL_MS = 2_000;
const START_POLL_MAX_MS = 15_000;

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
    refetchInterval: ({ state }) =>
      state.data?.state === 'being_started' && state.status !== 'error'
        ? Math.min(
            START_POLL_MAX_MS,
            START_POLL_MS * 2 ** state.dataUpdateCount,
          )
        : false,
  });
}

/** What a start would draw at most, and why it would be refused now (SP-200); read before the click. */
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
  attemptId: string,
  maximum: string,
) {
  return call(
    `/api/stories/${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/retry`,
    acknowledgementSchema,
    { ownerTag, method: 'POST', body: { maximum } },
  );
}
