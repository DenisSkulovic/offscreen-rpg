import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  libraryDocumentSchema,
  libraryHistorySchema,
  libraryPageSchema,
  passagePageSchema,
} from '@offscreen/story-play/schemas';
import {
  isTransientFailure,
  problemSchema,
  requestJson,
  type JsonParser,
} from '@offscreen/web-http';
import type { OpenedVersion } from './address';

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

/** At most one retry of a safe GET: a lost connection or deadline unless the server had refused (4xx), or a valid server error. */
function retryTransientOnce(failureCount: number, error: Error): boolean {
  return failureCount < 1 && isTransientFailure(error);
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
const archiveKey = (archive: StoryArchive) =>
  ['archive', archive.ownerTag, archive.storyId] as const;

/*
 * What a concrete passage shows never changes, so those reads stay fresh for the visit.
 * The passage list grows as the story goes on, so it uses the ordinary 30 s.
 */
const FIXED = { staleTime: Infinity, retry: retryTransientOnce } as const;

const passagePath = (passage: number) => `passages/${String(passage)}/library`;

/**
 * Resolves "latest" to a concrete passage (the list is newest first). Nothing is kept once the
 * screen no longer asks, so the next visit resolves it again (LW-2).
 */
export function latestPassageOptions(archive: StoryArchive) {
  return queryOptions({
    queryKey: [...archiveKey(archive), 'latest'],
    queryFn: ({ signal }) =>
      archive.readJson(
        storyPath(archive, 'passages'),
        passagePageSchema,
        signal,
      ),
    ...FIXED,
    gcTime: 0,
  });
}

export function passagesOptions(archive: StoryArchive) {
  return infiniteQueryOptions({
    queryKey: [...archiveKey(archive), 'passages'],
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        storyPath(archive, 'passages', { cursor: pageParam }),
        passagePageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    staleTime: 30_000,
    retry: retryTransientOnce,
  });
}

export function documentsOptions(archive: StoryArchive, passage: number) {
  return infiniteQueryOptions({
    queryKey: [...archiveKey(archive), passage, 'documents'],
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        storyPath(archive, passagePath(passage), { cursor: pageParam }),
        libraryPageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    ...FIXED,
  });
}

export function documentOptions(
  archive: StoryArchive,
  passage: number,
  { documentId, versionId }: OpenedVersion,
) {
  return queryOptions({
    queryKey: [...archiveKey(archive), passage, documentId, versionId],
    queryFn: ({ signal }) =>
      archive.readJson(
        storyPath(archive, `${passagePath(passage)}/${segment(documentId)}`, {
          versionId,
        }),
        libraryDocumentSchema,
        signal,
      ),
    ...FIXED,
  });
}

export function historyOptions(
  archive: StoryArchive,
  passage: number,
  documentId: string,
) {
  return queryOptions({
    queryKey: [...archiveKey(archive), passage, documentId, 'history'],
    queryFn: ({ signal }) =>
      archive.readJson(
        storyPath(
          archive,
          `${passagePath(passage)}/${segment(documentId)}/history`,
        ),
        libraryHistorySchema,
        signal,
      ),
    ...FIXED,
  });
}
