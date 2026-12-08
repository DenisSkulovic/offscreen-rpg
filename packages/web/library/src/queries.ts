import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  archiveDocumentSchema,
  archiveHistorySchema,
  archivePageSchema,
  problemSchema,
  publicationPageSchema,
} from '@offscreen/story-play/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';

export const isUnavailable = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

function get<T>(
  path: string,
  query: Record<string, string | number | undefined>,
  schema: JsonParser<T>,
  ownerTag: string,
  signal: AbortSignal,
): Promise<T> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const search = params.size ? `?${params}` : '';
  return requestJson({
    path: `/api/stories/${path}${search}`,
    ownerTag,
    signal,
    schema,
    problemSchema,
  });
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
