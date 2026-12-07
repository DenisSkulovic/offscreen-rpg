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

export function isOwnerRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      (error.status === 409 && error.code === 'web_owner_changed'))
  );
}

type CallOptions = {
  ownerTag: string;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal | undefined;
  expectedStatus?: number;
};

function call<T>(
  path: string,
  schema: JsonParser<T>,
  { ownerTag, method, body, signal, expectedStatus }: CallOptions,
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
  });
}

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
function retryTransient(failures: number, error: Error): boolean {
  return failures < 1 && isTransient(error);
}

function isTransient(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === 'transport' ||
      error.code === 'timeout' ||
      (error.status >= 500 && error.code !== 'invalid_problem'))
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

/*
 * Ordering of what may be shown for one story (FSX §5.2). Requests are numbered when issued.
 * `version` is never ordered. A 404 records the watermark: nothing issued up to that moment
 * can put private content back.
 */
type Gate = { issued: number; applied: number; watermark: number };

const gates = new WeakMap<QueryClient, Map<string, Gate>>();

function gateOf(client: QueryClient, ownerTag: string, storyId: string): Gate {
  let byStory = gates.get(client);
  if (!byStory) {
    gates.set(client, (byStory = new Map()));
  }
  const key = JSON.stringify([ownerTag, storyId]);
  let gate = byStory.get(key);
  if (!gate) {
    byStory.set(key, (gate = { issued: 0, applied: 0, watermark: 0 }));
  }
  return gate;
}

export type Refused = { kind: 'refused' };
export type StorySnapshot = { kind: 'story'; view: StoryView } | Refused;

const REFUSED: Refused = { kind: 'refused' };

const isRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

/** Root refusal dominates: the passage and the history pages go together. */
function refuseStory(
  client: QueryClient,
  gate: Gate,
  ownerTag: string,
  storyId: string,
) {
  gate.watermark = gate.issued;
  client.setQueryData<StorySnapshot>(
    storyKeys.story(ownerTag, storyId),
    REFUSED,
  );
  client.removeQueries({
    queryKey: storyKeys.publications(ownerTag, storyId),
    type: 'inactive',
  });
}

export function storyViewOptions(
  ownerTag: string,
  storyId: string,
  initial?: StoryView,
) {
  return queryOptions({
    queryKey: storyKeys.story(ownerTag, storyId),
    queryFn: async ({ client, signal }): Promise<StorySnapshot> => {
      const gate = gateOf(client, ownerTag, storyId);
      const sequence = ++gate.issued;
      const stale = () =>
        sequence <= gate.applied || sequence <= gate.watermark;
      const current = () => {
        const cached = client.getQueryData<StorySnapshot>(
          storyKeys.story(ownerTag, storyId),
        );
        if (!cached) {
          throw new ApiError(0, 'superseded');
        }
        return cached;
      };
      let view: StoryView;
      try {
        view = await call(segment(storyId), storyViewSchema, {
          ownerTag,
          signal,
        });
      } catch (error) {
        if (stale()) {
          return current();
        }
        if (!isRefusal(error)) {
          throw error;
        }
        gate.applied = sequence;
        refuseStory(client, gate, ownerTag, storyId);
        return REFUSED;
      }
      if (stale()) {
        return current();
      }
      gate.applied = sequence;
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

/** A history read under the same watermark as the story. */
async function readHistory<T>(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
  read: () => Promise<T>,
  /** A missing single passage says nothing about the story itself. */
  refusesStory = true,
): Promise<T | Refused> {
  const gate = gateOf(client, ownerTag, storyId);
  const sequence = ++gate.issued;
  try {
    const result = await read();
    return sequence <= gate.watermark ? REFUSED : result;
  } catch (error) {
    if (!isRefusal(error)) {
      throw error;
    }
    if (refusesStory) {
      refuseStory(client, gate, ownerTag, storyId);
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
      readHistory(client, ownerTag, storyId, async () => {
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
