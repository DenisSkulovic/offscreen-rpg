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

/**
 * A failed read. `status` is the HTTP status (0 when no response arrived) and `code` the
 * Problem Details code; the owner scope matches both to handle a lost or changed session.
 */
export class StoriesRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Sent with `launch_unknown`: from then, absence can be proven (FSX §5.1). */
    readonly certainAfter?: string,
  ) {
    super(`Stories request failed: ${status} ${code}`);
    this.name = 'StoriesRequestError';
  }
}

export type StoriesRequest = {
  ownerTag: string;
  signal?: AbortSignal;
  /** Empty in the browser (same origin); the server loaders pass the internal API origin. */
  origin?: string;
  cookie?: string;
};

type Schema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

type Call = StoriesRequest & {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  headers?: Record<string, string>;
  expect?: number;
};

/** The code of a refusal body that is not a complete problem document. */
function codeOf(payload: unknown): string {
  const code = (payload as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unexpected_response';
}

async function call<T>(
  path: string,
  schema: Schema<T>,
  {
    ownerTag,
    signal,
    origin = '',
    cookie,
    method = 'GET',
    body,
    headers,
    expect = 200,
  }: Call,
): Promise<T> {
  const timeout = AbortSignal.timeout(method === 'GET' ? 10_000 : 15_000);
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'X-Offscreen-Owner': ownerTag,
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    // A cancelled query is not a failed one.
    if (signal?.aborted) throw error;
    throw new StoriesRequestError(0, 'network_unavailable');
  }
  const payload: unknown = await response.json().catch(() => null);
  if (response.status !== expect) {
    const problem = problemSchema.safeParse(payload);
    throw problem.success
      ? new StoriesRequestError(
          response.status,
          problem.data.code,
          problem.data.certainAfter,
        )
      : new StoriesRequestError(response.status, codeOf(payload));
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new StoriesRequestError(response.status, 'malformed_response');
  }
  return parsed.data;
}

export function isOwnerRefusal(error: unknown): boolean {
  return (
    error instanceof StoriesRequestError &&
    (error.status === 401 || error.code === 'web_owner_changed')
  );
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

export function fetchHome(request: StoriesRequest): Promise<HomeView> {
  return call('/api/stories/home', homeViewSchema, request);
}

export function fetchStoryPage(
  cursor: ListStoriesQuery['cursor'],
  request: StoriesRequest,
): Promise<StoryPage> {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
  return call(`/api/stories${query}`, storyPageSchema, request);
}

/** At most one retry of a safe GET, for a transport or server failure only. */
function retryTransientOnce(failureCount: number, error: Error): boolean {
  return (
    failureCount < 1 &&
    error instanceof StoriesRequestError &&
    (error.status === 0 || error.status >= 500)
  );
}

const STALE_TIME_MS = 30_000;

export function homeQueryOptions(ownerTag: string) {
  return queryOptions({
    queryKey: ['stories', ownerTag, 'home'],
    queryFn: ({ signal }) => fetchHome({ ownerTag, signal }),
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

export function storyListQueryOptions(ownerTag: string) {
  return infiniteQueryOptions({
    queryKey: ['stories', ownerTag, 'list'],
    queryFn: ({ pageParam, signal }) =>
      fetchStoryPage(pageParam, { ownerTag, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: STALE_TIME_MS,
    retry: retryTransientOnce,
  });
}

function catalogueOptions<T>(
  ownerTag: string,
  path: string,
  schema: Schema<T>,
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

const launchPath = (launchId: string) =>
  `/api/stories/launches/${encodeURIComponent(launchId)}`;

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
    ...(quoteToken ? { headers: { 'X-Offscreen-Quote': quoteToken } } : {}),
  });
}
