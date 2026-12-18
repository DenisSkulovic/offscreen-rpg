import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from '@tanstack/react-query';
import { collectionPageSchema } from '@offscreen/document-collections/schemas';
import type { ListStoriesQuery } from '@offscreen/stories/schemas';
import {
  catalogueExperiencesSchema,
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
  homeViewSchema,
  launchQuoteResponseSchema,
  launchReceiptSchema,
  launchViewSchema,
  problemSchema,
  storyPageSchema,
  type LaunchQuoteResponse,
  type LaunchRequest,
  type LaunchSelection,
  type HomeView,
  type StoryPage,
} from '@offscreen/story-play/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';
import { homePath, launchPath, storyListPath } from './paths';

interface Call {
  ownerTag: string;
  signal?: AbortSignal;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  expect?: number;
  quoteToken?: string;
}

function call<T>(
  path: string,
  schema: JsonParser<T>,
  { ownerTag, signal, method, body, expect, quoteToken }: Call,
): Promise<T> {
  return requestJson({
    path,
    ownerTag,
    schema,
    problemSchema,
    ...(method ? { method } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
    ...(expect !== undefined ? { expectedStatus: expect } : {}),
    ...(quoteToken !== undefined ? { quoteToken } : {}),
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

export function fetchHome(
  ownerTag: string,
  signal?: AbortSignal,
): Promise<HomeView> {
  return call(homePath, homeViewSchema, {
    ownerTag,
    ...(signal ? { signal } : {}),
  });
}

export function fetchStoryPage(
  cursor: ListStoriesQuery['cursor'],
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

export function homeQueryOptions(ownerTag: string) {
  return queryOptions({
    queryKey: ['stories', ownerTag, 'home'],
    queryFn: ({ signal }) => fetchHome(ownerTag, signal),
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

export function storyListQueryOptions(ownerTag: string) {
  return infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'list'],
    queryFn: ({ pageParam, signal }) =>
      fetchStoryPage(pageParam, ownerTag, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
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

/** Asked again this long before the quote expires, so a start never carries an expiring consent. */
const QUOTE_MARGIN_MS = 30_000;

/** How long a quote may still be shown and consented to; 0 once it is about to expire. */
export function quoteFreshFor(quote: LaunchQuoteResponse): number {
  return Math.max(
    0,
    Date.parse(quote.expiresAt) - Date.now() - QUOTE_MARGIN_MS,
  );
}

/** A 4xx answer is the server's refusal, named by its code; anything else is not. */
export function refusalCode(error: unknown): string | null {
  return error instanceof ApiError && error.status >= 400 && error.status < 500
    ? error.code
    : null;
}

/**
 * The server's quote of one exact selection. A quote admits nothing, so it is read like a
 * query. It is fresh until shortly before it expires and is read again then, so the
 * maximum shown is always one that can still be consented to.
 */
export function launchQuoteOptions(
  ownerTag: string,
  selection: LaunchSelection | null,
) {
  return queryOptions({
    queryKey: ['stories', ownerTag, 'launch-quote', selection],
    queryFn: selection
      ? ({ signal }) =>
          call('/api/stories/launch-quotes', launchQuoteResponseSchema, {
            ownerTag,
            signal,
            method: 'POST',
            body: selection,
          })
      : skipToken,
    staleTime: ({ state }) => (state.data ? quoteFreshFor(state.data) : 0),
    // Re-read as the quote goes stale; after failed re-reads, wait longer each time (up to 30 s).
    refetchInterval: ({ state }) =>
      state.data
        ? Math.max(
            Math.min(30_000, 1_000 * 2 ** state.fetchFailureCount),
            quoteFreshFor(state.data),
          )
        : false,
    retry: retryTransientOnce,
  });
}

export function putLaunch(
  ownerTag: string,
  launchId: string,
  body: LaunchRequest,
) {
  return call(launchPath(launchId), launchReceiptSchema, {
    ownerTag,
    method: 'PUT',
    body,
    expect: 202,
  });
}

export function getLaunch(
  ownerTag: string,
  launchId: string,
  quoteToken?: string,
  signal?: AbortSignal,
) {
  return call(launchPath(launchId), launchViewSchema, {
    ownerTag,
    ...(signal ? { signal } : {}),
    ...(quoteToken !== undefined ? { quoteToken } : {}),
  });
}
