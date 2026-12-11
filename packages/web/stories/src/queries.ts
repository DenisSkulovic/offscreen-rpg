import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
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
  type LaunchRequest,
  type LaunchSelection,
  type HomeView,
  type StoryPage,
} from '@offscreen/story-play/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';
import { homePath, launchPath, storyListPath } from './paths';

type Call = {
  ownerTag: string;
  signal?: AbortSignal;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  expect?: number;
  quoteToken?: string;
};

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

const devCapabilitiesSchema = {
  safeParse: (value: unknown) => ({
    success: true as const,
    data: {
      inspect: (value as { inspect?: unknown } | null)?.inspect === true,
      hold: (value as { hold?: unknown } | null)?.hold === true,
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
  return queryOptions({
    // eslint-disable-next-line @tanstack/query/exhaustive-deps -- each path has one fixed schema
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

/** A quote admits nothing. */
export function requestLaunchQuote(
  ownerTag: string,
  selection: LaunchSelection,
) {
  return call('/api/stories/launch-quotes', launchQuoteResponseSchema, {
    ownerTag,
    method: 'POST',
    body: selection,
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
