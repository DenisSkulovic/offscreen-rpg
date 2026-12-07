import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { ListStoriesQuery } from '@offscreen/stories/schemas';
import {
  homeViewSchema,
  storyPageSchema,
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

async function problemCode(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unexpected_response';
}

async function getJson<T>(
  path: string,
  schema: Schema<T>,
  { ownerTag, signal, origin = '', cookie }: StoriesRequest,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method: 'GET',
      headers: {
        'X-Offscreen-Owner': ownerTag,
        ...(cookie ? { cookie } : {}),
      },
      cache: 'no-store',
      redirect: 'error',
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    // A cancelled query is not a failed one.
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new StoriesRequestError(0, 'network_unavailable');
  }
  if (response.status !== 200) {
    throw new StoriesRequestError(response.status, await problemCode(response));
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new StoriesRequestError(response.status, 'malformed_response');
  }
  return parsed.data;
}

export function fetchHome(request: StoriesRequest): Promise<HomeView> {
  return getJson('/api/stories/home', homeViewSchema, request);
}

export function fetchStoryPage(
  cursor: ListStoriesQuery['cursor'],
  request: StoriesRequest,
): Promise<StoryPage> {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
  return getJson(`/api/stories${query}`, storyPageSchema, request);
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
