import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  archiveDocumentSchema,
  archiveHistorySchema,
  archivePageSchema,
  problemSchema,
  publicationPageSchema,
} from '@offscreen/story-play/schemas';

const READ_TIMEOUT_MS = 10_000;

/** `status` and `code` are what the owner scope matches. Status 0 is a transport loss. */
export class ArchiveRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ArchiveRequestError';
  }
}

export const isUnavailable = (error: unknown): boolean =>
  error instanceof ArchiveRequestError && error.status === 404;

type Parser<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

async function get<T>(
  path: string,
  query: Record<string, string | number | undefined>,
  schema: Parser<T>,
  ownerTag: string,
  signal: AbortSignal,
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.size ? `?${params}` : '';
  let response: Response;
  try {
    response = await fetch(`/api/stories/${path}${search}`, {
      headers: { 'X-Offscreen-Owner': ownerTag },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ArchiveRequestError(0, 'transport');
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const problem = problemSchema.safeParse(payload);
    throw new ArchiveRequestError(
      response.status,
      problem.success ? problem.data.code : 'unknown',
    );
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ArchiveRequestError(response.status, 'malformed');
  }
  return parsed.data;
}

const segment = encodeURIComponent;

/*
 * Every read is exact and private: no automatic retry (a retry is the reader's click), no
 * refetch behind the reader's back, and nothing kept once it leaves the screen.
 */
const EXACT = {
  retry: false,
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

/** Resolves "latest" to a concrete publication, once per visit. */
export function latestPublicationOptions(ownerTag: string, storyId: string) {
  return queryOptions({
    queryKey: [ownerTag, 'archive', storyId, 'latest'],
    queryFn: ({ signal }) =>
      get(
        `${segment(storyId)}/archive`,
        { limit: 1 },
        archivePageSchema,
        ownerTag,
        signal,
      ),
    ...EXACT,
  });
}

export function publicationChoicesOptions(ownerTag: string, storyId: string) {
  return infiniteQueryOptions({
    queryKey: [ownerTag, 'archive', storyId, 'publications'],
    queryFn: ({ pageParam, signal }) =>
      get(
        `${segment(storyId)}/publications`,
        { cursor: pageParam },
        publicationPageSchema,
        ownerTag,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...EXACT,
  });
}

export function documentListOptions(
  ownerTag: string,
  storyId: string,
  publicationId: string,
) {
  return infiniteQueryOptions({
    queryKey: [ownerTag, 'archive', storyId, publicationId, 'documents'],
    queryFn: ({ pageParam, signal }) =>
      get(
        `${segment(storyId)}/archive`,
        { publicationId, cursor: pageParam, limit: 100 },
        archivePageSchema,
        ownerTag,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...EXACT,
  });
}

export type DocumentIdentity = {
  publicationId: string;
  edition: number;
  documentId: string;
  versionId: string;
  start: number;
};

export function documentOptions(
  ownerTag: string,
  storyId: string,
  { publicationId, edition, documentId, versionId, start }: DocumentIdentity,
) {
  return queryOptions({
    queryKey: [
      ownerTag,
      'archive',
      storyId,
      publicationId,
      edition,
      documentId,
      versionId,
      start,
    ],
    queryFn: ({ signal }) =>
      get(
        `${segment(storyId)}/archive/${segment(publicationId)}/documents/${segment(documentId)}`,
        { versionId, start: start || undefined },
        archiveDocumentSchema,
        ownerTag,
        signal,
      ),
    ...EXACT,
  });
}

export function historyOptions(
  ownerTag: string,
  storyId: string,
  publicationId: string,
  documentId: string,
) {
  return infiniteQueryOptions({
    queryKey: [
      ownerTag,
      'archive',
      storyId,
      publicationId,
      documentId,
      'history',
    ],
    queryFn: ({ pageParam, signal }) =>
      get(
        `${segment(storyId)}/archive/${segment(publicationId)}/documents/${segment(documentId)}/history`,
        { cursor: pageParam },
        archiveHistorySchema,
        ownerTag,
        signal,
      ),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...EXACT,
  });
}
