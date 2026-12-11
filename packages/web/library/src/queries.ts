import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  archiveDocumentSchema,
  archiveHistorySchema,
  archivePageSchema,
  problemSchema,
  publicationPageSchema,
} from '@offscreen/story-play/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';
import type { OpenDocument } from './address';

/** Reads one JSON resource of the API. The browser and the server each supply their own transport. */
type ReadJson = <T>(
  path: string,
  schema: JsonParser<T>,
  signal?: AbortSignal,
) => Promise<T>;

/** One story's archive as one signed-in participant reads it. */
export interface StoryArchive {
  storyId: string;
  ownerTag: string;
  readJson: ReadJson;
}

export function browserArchive(
  storyId: string,
  ownerTag: string,
): StoryArchive {
  return {
    storyId,
    ownerTag,
    readJson: (path, schema, signal) =>
      requestJson({
        path,
        ownerTag,
        schema,
        problemSchema,
        ...(signal && { signal }),
      }),
  };
}

/** A read the address can never satisfy: it is malformed (400) or names nothing this reader may see (404). */
export function isUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 400 || error.status === 404)
  );
}

/** At most one retry of a safe GET: a lost connection or deadline unless the server had refused (4xx), or a valid server error. */
function retryTransientOnce(failureCount: number, error: Error): boolean {
  if (failureCount >= 1 || !(error instanceof ApiError)) {
    return false;
  }
  const refused = error.status >= 400 && error.status < 500;
  const lost =
    (error.code === 'transport' || error.code === 'timeout') && !refused;
  return lost || (error.status >= 500 && error.code !== 'invalid_problem');
}

function storyPath(
  archive: StoryArchive,
  rest: string,
  query: Record<string, string | number | undefined> = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const search = params.size ? `?${params}` : '';
  return `/api/stories/${encodeURIComponent(archive.storyId)}/${rest}${search}`;
}

const segment = encodeURIComponent;
const keyOf = (archive: StoryArchive) =>
  ['archive', archive.ownerTag, archive.storyId] as const;

/*
 * What a concrete publication shows never changes, so those reads stay fresh for the visit.
 * The passage list grows as the story goes on, so it uses the ordinary 30 s.
 */
const FIXED = { staleTime: Infinity, retry: retryTransientOnce } as const;

/**
 * Resolves "latest" to a concrete publication. Nothing is kept once the screen no longer asks,
 * so the next visit resolves it again (LW-2).
 */
export function latestPublicationOptions(archive: StoryArchive) {
  return queryOptions({
    queryKey: [...keyOf(archive), 'latest'],
    queryFn: ({ signal }) =>
      archive.readJson(
        storyPath(archive, 'archive', { limit: 1 }),
        archivePageSchema,
        signal,
      ),
    ...FIXED,
    gcTime: 0,
  });
}

export function publicationsOptions(archive: StoryArchive) {
  return infiniteQueryOptions({
    queryKey: [...keyOf(archive), 'publications'],
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        storyPath(archive, 'publications', { cursor: pageParam }),
        publicationPageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 30_000,
    retry: retryTransientOnce,
  });
}

export function documentsOptions(archive: StoryArchive, publicationId: string) {
  return infiniteQueryOptions({
    queryKey: [...keyOf(archive), publicationId, 'documents'],
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        storyPath(archive, 'archive', {
          publicationId,
          cursor: pageParam,
          limit: 100,
        }),
        archivePageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...FIXED,
  });
}

export function documentOptions(
  archive: StoryArchive,
  publicationId: string,
  { documentId, versionId, start }: OpenDocument,
) {
  return queryOptions({
    queryKey: [...keyOf(archive), publicationId, documentId, versionId, start],
    queryFn: ({ signal }) =>
      archive.readJson(
        storyPath(
          archive,
          `archive/${segment(publicationId)}/documents/${segment(documentId)}`,
          { versionId, start: start || undefined },
        ),
        archiveDocumentSchema,
        signal,
      ),
    ...FIXED,
  });
}

export function historyOptions(
  archive: StoryArchive,
  publicationId: string,
  documentId: string,
) {
  return infiniteQueryOptions({
    queryKey: [...keyOf(archive), publicationId, documentId, 'history'],
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        storyPath(
          archive,
          `archive/${segment(publicationId)}/documents/${segment(documentId)}/history`,
          { cursor: pageParam },
        ),
        archiveHistorySchema,
        signal,
      ),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor,
    ...FIXED,
  });
}
