import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from '@tanstack/react-query';
import {
  archivePageSchema,
  commandQuoteResponseSchema,
  type CommandQuoteRequest,
  operationViewSchema,
  problemSchema,
  type Publication,
  publicationPageSchema,
  publicationSchema,
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/schemas';

const READ_TIMEOUT_MS = 10_000;
const WRITE_TIMEOUT_MS = 15_000;

/**
 * What every fetcher here throws: the numeric `status` and the Problem Details `code` the owner
 * scope matches. Status 0 is a transport loss or timeout.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export function isOwnerRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.code === 'web_owner_changed')
  );
}

type Parser<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

type CallOptions = {
  ownerTag: string;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal | undefined;
};

async function call<T>(
  path: string,
  schema: Parser<T>,
  { ownerTag, method = 'GET', body, signal }: CallOptions,
): Promise<T> {
  const timeout = AbortSignal.timeout(
    method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS,
  );
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`/api/stories/${path}`, {
      method,
      headers: {
        'X-Offscreen-Owner': ownerTag,
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    payload = await response.json().catch(() => undefined);
  } catch {
    throw new ApiError(0, 'transport');
  }
  if (!response.ok) {
    const problem = problemSchema.safeParse(payload);
    throw new ApiError(
      response.status,
      problem.success ? problem.data.code : 'unknown',
    );
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiError(response.status, 'malformed');
  return parsed.data;
}

/** At most one retry of a safe GET, for a transient failure only. */
function retryTransient(failures: number, error: Error): boolean {
  return (
    failures < 1 &&
    error instanceof ApiError &&
    (error.status === 0 || error.status >= 500)
  );
}

const segment = encodeURIComponent;

export const storyKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'view'] as const,
  publications: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'publications'] as const,
  quote: (ownerTag: string, storyId: string, request: QuoteTuple) =>
    [ownerTag, 'story', storyId, 'quote', request] as const,
};

export type Refused = { kind: 'refused' };
export type StorySnapshot = { kind: 'story'; view: StoryView } | Refused;

const REFUSED: Refused = { kind: 'refused' };

const isRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

/**
 * Root refusal dominates. The story entry itself is the refusal marker; removing the history
 * entries also cancels their reads, so Query discards whatever they answer later.
 */
function refuseStory(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
) {
  client.setQueryData<StorySnapshot>(
    storyKeys.story(ownerTag, storyId),
    REFUSED,
  );
  const history = storyKeys.publications(ownerTag, storyId);
  // Observed entries too: otherwise they return with the next visit.
  client.removeQueries({ queryKey: history });
}

export function storyViewOptions(
  ownerTag: string,
  storyId: string,
  initial?: StoryView,
) {
  return queryOptions({
    queryKey: storyKeys.story(ownerTag, storyId),
    queryFn: async ({ client, signal }): Promise<StorySnapshot> => {
      let view: StoryView;
      try {
        view = await call(segment(storyId), storyViewSchema, {
          ownerTag,
          signal,
        });
      } catch (error) {
        // A cancelled read has no side effect, even if the transport answered anyway.
        // mutation witness: check removed
        if (!isRefusal(error)) throw error;
        refuseStory(client, ownerTag, storyId);
        return REFUSED;
      }
      // mutation witness: check removed
      const cached = client.getQueryData<StorySnapshot>(
        storyKeys.story(ownerTag, storyId),
      );
      // Equal versions keep the same object: no re-render and no focus change.
      return cached?.kind === 'story' && cached.view.version === view.version
        ? cached
        : { kind: 'story', view };
    },
    ...(initial && {
      initialData: { kind: 'story', view: initial } as StorySnapshot,
    }),
    staleTime: 30_000,
    // The refusal marker must not be collected while older payloads can still arrive.
    gcTime: Infinity,
    retry: retryTransient,
  });
}

/** A history read; a refusal of the story cancels it. */
async function readHistory<T>(
  client: QueryClient,
  signal: AbortSignal,
  ownerTag: string,
  storyId: string,
  read: () => Promise<T>,
  /** A missing single passage says nothing about the story itself. */
  refusesStory = true,
): Promise<T | Refused> {
  try {
    const result = await read();
    // mutation witness: check removed
    return result;
  } catch (error) {
    // mutation witness: check removed
    if (!isRefusal(error)) throw error;
    if (refusesStory) {
      // A story read already under way predates this refusal.
      await client.cancelQueries({
        queryKey: storyKeys.story(ownerTag, storyId),
      });
      refuseStory(client, ownerTag, storyId);
    }
    return REFUSED;
  }
}

export type HistoryPage =
  | {
      kind: 'page';
      publications: Publication[];
      nextCursor?: string | undefined;
    }
  | Refused;

export function publicationPagesOptions(ownerTag: string, storyId: string) {
  return infiniteQueryOptions({
    queryKey: storyKeys.publications(ownerTag, storyId),
    queryFn: ({ client, signal, pageParam }): Promise<HistoryPage> =>
      readHistory(client, signal, ownerTag, storyId, async () => {
        const query = pageParam ? `?cursor=${segment(pageParam)}` : '';
        const page = await call(
          `${segment(storyId)}/publications${query}`,
          publicationPageSchema,
          { ownerTag, signal },
        );
        return { kind: 'page' as const, ...page };
      }),
    initialPageParam: '',
    getNextPageParam: (last) =>
      last.kind === 'page' ? last.nextCursor : undefined,
    staleTime: 30_000,
    retry: retryTransient,
  });
}

export function publicationOptions(
  ownerTag: string,
  storyId: string,
  sequence: number,
) {
  return queryOptions({
    queryKey: [...storyKeys.publications(ownerTag, storyId), sequence],
    queryFn: ({ client, signal }) =>
      readHistory(
        client,
        signal,
        ownerTag,
        storyId,
        async () => ({
          kind: 'publication' as const,
          publication: await call(
            `${segment(storyId)}/publications/${sequence}`,
            publicationSchema,
            { ownerTag, signal },
          ),
        }),
        false,
      ),
    staleTime: 30_000,
    retry: retryTransient,
  });
}

type WithoutKey<T> = T extends unknown ? Omit<T, 'commandKey'> : never;
/** The purpose and exact tuple a quote is bound to. */
export type QuoteTuple = WithoutKey<CommandQuoteRequest>;

/** A quote has no effect. Each one is bound to the new command key it returns. */
export function requestQuote(
  ownerTag: string,
  storyId: string,
  request: QuoteTuple,
  signal?: AbortSignal,
) {
  return call(`${segment(storyId)}/quotes`, commandQuoteResponseSchema, {
    ownerTag,
    method: 'POST',
    body: { ...request, commandKey: crypto.randomUUID() },
    signal,
  });
}

/** The maximum shown on a control. It is replaced only by a click or a new tuple. */
export function quoteOptions(
  ownerTag: string,
  storyId: string,
  request: QuoteTuple,
) {
  return queryOptions({
    queryKey: storyKeys.quote(ownerTag, storyId, request),
    queryFn: ({ signal }) => requestQuote(ownerTag, storyId, request, signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

const COMMAND_PATHS = {
  decision: 'decisions',
  'opening-start': 'opening-start',
  retry: 'retries',
} as const;

/** The 202 receipt is only an acknowledgement; its fields are read again from the story. */
export function putCommand(
  ownerTag: string,
  storyId: string,
  purpose: QuoteTuple['purpose'],
  operationId: string,
  body: unknown,
  receiptSchema: Parser<unknown>,
) {
  return call(
    `${segment(storyId)}/${COMMAND_PATHS[purpose]}/${segment(operationId)}`,
    receiptSchema,
    { ownerTag, method: 'PUT', body },
  );
}

export function getOperation(
  ownerTag: string,
  storyId: string,
  operationId: string,
) {
  return call(
    `${segment(storyId)}/operations/${segment(operationId)}`,
    operationViewSchema,
    { ownerTag },
  );
}

/**
 * Whether this deployment serves this story's archive. Any refusal, including the 404 of a
 * deployment without the routes, means no link. Asked again after a new passage.
 */
export function archiveAvailableOptions(
  ownerTag: string,
  storyId: string,
  publicationId: string | null,
) {
  return queryOptions({
    queryKey: [ownerTag, 'story', storyId, 'archive', publicationId],
    queryFn: async ({ signal }) => {
      await call(`${segment(storyId)}/archive?limit=1`, archivePageSchema, {
        ownerTag,
        signal,
      });
      return true;
    },
    retry: false,
    staleTime: Infinity,
  });
}
