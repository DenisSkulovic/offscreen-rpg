import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  attemptEventsPageSchema,
  workbenchSchema,
} from '@offscreen/story-play/schemas';

const READ_TIMEOUT_MS = 10_000;

/** `status` is what the screen and the owner scope match. Status 0 is a transport loss. */
export class WorkbenchRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'WorkbenchRequestError';
  }
}

/** The grant is gone or never existed: nothing read under it may stay on screen. */
export const isConcealed = (error: unknown): boolean =>
  error instanceof WorkbenchRequestError && error.status === 404;

type Parser<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

async function get<T>(
  path: string,
  schema: Parser<T>,
  ownerTag: string,
  signal: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/dev/stories/${path}`, {
      headers: { 'X-Offscreen-Owner': ownerTag },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new WorkbenchRequestError(0, 'transport');
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const code = (payload as { code?: unknown } | undefined)?.code;
    throw new WorkbenchRequestError(
      response.status,
      typeof code === 'string' ? code : 'unknown',
    );
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new WorkbenchRequestError(response.status, 'malformed');
  }
  return parsed.data;
}

/** The `dev` tier never shares a key with a player read. */
export const devKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'dev', storyId] as const,
};

const PRIVATE = {
  retry: false,
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
} as const;

/** Without `attempt` the server selects the latest one. */
export function workbenchOptions(
  ownerTag: string,
  storyId: string,
  attempt: string | undefined,
) {
  return queryOptions({
    queryKey: [
      ...devKeys.story(ownerTag, storyId),
      'workbench',
      attempt ?? 'latest',
    ],
    queryFn: ({ signal }) => {
      const search = attempt ? `?${new URLSearchParams({ attempt })}` : '';
      return get(
        `${encodeURIComponent(storyId)}/workbench${search}`,
        workbenchSchema,
        ownerTag,
        signal,
      );
    },
    ...PRIVATE,
  });
}

export function attemptEventsOptions(
  ownerTag: string,
  storyId: string,
  attemptId: string,
) {
  return infiniteQueryOptions({
    queryKey: [...devKeys.story(ownerTag, storyId), 'events', attemptId],
    queryFn: ({ pageParam, signal }) => {
      const search = pageParam
        ? `?${new URLSearchParams({ after: pageParam })}`
        : '';
      return get(
        `${encodeURIComponent(storyId)}/attempts/${encodeURIComponent(attemptId)}/events${search}`,
        attemptEventsPageSchema,
        ownerTag,
        signal,
      );
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.more ? last.cursor : undefined),
    ...PRIVATE,
  });
}
