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
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';

type CallOptions = {
  ownerTag: string;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal | undefined;
  expectedStatus?: number;
  quoteToken?: string | undefined;
};

function call<T>(
  path: string,
  schema: JsonParser<T>,
  { ownerTag, method, body, signal, expectedStatus, quoteToken }: CallOptions,
): Promise<T> {
  return requestJson({
    path: `/api/stories/${path}`,
    ownerTag,
    schema,
    problemSchema,
    ...(method ? { method } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
    ...(expectedStatus !== undefined ? { expectedStatus } : {}),
    ...(quoteToken !== undefined ? { quoteToken } : {}),
  });
}

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
function retryTransient(failures: number, error: Error): boolean {
  return failures < 1 && isTransient(error);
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

const segment = encodeURIComponent;

export const storyKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'view'] as const,
  publications: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'publications'] as const,
  quote: (ownerTag: string, storyId: string, request: QuoteTuple) =>
    [ownerTag, 'story', storyId, 'quote', request] as const,
  /** Outlives the story snapshot, so it sits outside the `story` prefix. */
  refusal: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story-refusal', storyId] as const,
};

export type Refused = { kind: 'refused' };
export type StorySnapshot = { kind: 'story'; view: StoryView } | Refused;

const REFUSED: Refused = { kind: 'refused' };

const isRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

/**
 * Whether this session has been refused the story and has not read it since. A server
 * snapshot rendered before the refusal must then not be used as initial data.
 */
export function isStoryRefused(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
): boolean {
  return client.getQueryData(storyKeys.refusal(ownerTag, storyId)) === true;
}

/**
 * Root refusal dominates its descendants. Removing the history entries also cancels their
 * reads, so Query discards whatever they answer later. Only the bare marker is retained for
 * the life of the cache; story content keeps the normal lifetime.
 */
function refuseStory(client: QueryClient, ownerTag: string, storyId: string) {
  const marker = storyKeys.refusal(ownerTag, storyId);
  client.setQueryDefaults(marker, { gcTime: Infinity });
  client.setQueryData(marker, true);
  client.setQueryData<StorySnapshot>(
    storyKeys.story(ownerTag, storyId),
    REFUSED,
  );
  client.removeQueries({
    queryKey: storyKeys.publications(ownerTag, storyId),
  });
}

/*
 * Ordering is Query's own: a newer read cancels the older one, and a cancelled `queryFn`
 * has no side effect, even if the transport answered anyway. `version` is never ordered.
 */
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
        signal.throwIfAborted();
        if (!isRefusal(error)) {
          throw error;
        }
        refuseStory(client, ownerTag, storyId);
        return REFUSED;
      }
      signal.throwIfAborted();
      client.removeQueries({
        queryKey: storyKeys.refusal(ownerTag, storyId),
      });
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
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (!isRefusal(error)) {
      throw error;
    }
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
  receiptSchema: JsonParser<unknown>,
) {
  return call(
    `${segment(storyId)}/${COMMAND_PATHS[purpose]}/${segment(operationId)}`,
    receiptSchema,
    { ownerTag, method: 'PUT', body, expectedStatus: 202 },
  );
}

export function getOperation(
  ownerTag: string,
  storyId: string,
  operationId: string,
  /** The command's own quote; once expired it lets the server prove non-admission. */
  quoteToken?: string,
) {
  return call(
    `${segment(storyId)}/operations/${segment(operationId)}`,
    operationViewSchema,
    { ownerTag, quoteToken },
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
