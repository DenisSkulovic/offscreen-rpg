import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from '@tanstack/react-query';
import {
  type LibraryHistory,
  libraryDocumentSchema,
  libraryHistorySchema,
  libraryPageSchema,
  passagePageSchema,
} from '@offscreen/story-play/schemas';
import {
  problemSchema,
  requestJson,
  type JsonParser,
} from '@offscreen/web-http';
import type { OpenedVersion } from './address';

/** One story's archive as one signed-in participant reads it. */
export interface StoryArchive {
  storyId: string;
  ownerTag: string;
  /** Reads one JSON resource of the API. The browser and the server each supply their own transport. */
  readJson: <T>(
    path: string,
    schema: JsonParser<T>,
    signal?: AbortSignal,
  ) => Promise<T>;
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

const archiveKey = (
  { ownerTag, storyId }: StoryArchive,
  kind: 'latest' | 'passages' | 'documents' | 'document' | 'history',
  ...ids: (string | number | undefined)[]
) => ['library', ownerTag, kind, storyId, ...ids] as const;

const segment = encodeURIComponent;
const passagesPath = ({ storyId }: StoryArchive) =>
  `/api/stories/${segment(storyId)}/passages`;
const documentsPath = (archive: StoryArchive, passage: number) =>
  `${passagesPath(archive)}/${String(passage)}/library`;
const withQuery = (path: string, name: string, value: string | undefined) =>
  value === undefined
    ? path
    : `${path}?${new URLSearchParams({ [name]: value })}`;

/*
 * What a concrete passage shows never changes, so it is read once; `Infinity` would still read
 * a list again after a further page failed. The passages grow, so they keep the ordinary freshness.
 */
const FIXED = { staleTime: 'static' } as const;

/**
 * Resolves "latest" to a concrete passage (the list is newest first). Nothing is kept once the
 * screen no longer asks, so the next visit resolves it again (LW-2).
 */
export const latestPassageOptions = (archive: StoryArchive) =>
  queryOptions({
    queryKey: archiveKey(archive, 'latest'),
    queryFn: ({ signal }) =>
      archive.readJson(passagesPath(archive), passagePageSchema, signal),
    gcTime: 0,
  });

export const passagesOptions = (archive: StoryArchive) =>
  infiniteQueryOptions({
    queryKey: archiveKey(archive, 'passages'),
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        withQuery(passagesPath(archive), 'cursor', pageParam),
        passagePageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
  });

export const documentsOptions = (archive: StoryArchive, passage: number) =>
  infiniteQueryOptions({
    queryKey: archiveKey(archive, 'documents', passage),
    queryFn: ({ pageParam, signal }) =>
      archive.readJson(
        withQuery(documentsPath(archive, passage), 'cursor', pageParam),
        libraryPageSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    ...FIXED,
  });

/** Reads nothing while no document is open. */
export const documentOptions = (
  archive: StoryArchive,
  passage: number,
  open: OpenedVersion | undefined,
) =>
  queryOptions({
    queryKey: archiveKey(
      archive,
      'document',
      passage,
      open?.documentId,
      open?.versionId,
    ),
    queryFn: open
      ? ({ signal }) =>
          archive.readJson(
            withQuery(
              `${documentsPath(archive, passage)}/${segment(open.documentId)}`,
              'versionId',
              open.versionId,
            ),
            libraryDocumentSchema,
            signal,
          )
      : skipToken,
    ...FIXED,
  });

/** Reads nothing while no document is open. The history as of another passage stays until this one is read. */
export const historyOptions = (
  archive: StoryArchive,
  passage: number,
  documentId: string | undefined,
) =>
  queryOptions({
    queryKey: archiveKey(archive, 'history', passage, documentId),
    queryFn:
      documentId === undefined
        ? skipToken
        : ({ signal }) =>
            archive.readJson(
              `${documentsPath(archive, passage)}/${segment(documentId)}/history`,
              libraryHistorySchema,
              signal,
            ),
    placeholderData: (previous: LibraryHistory | undefined, query) =>
      query?.queryKey.at(-1) === documentId ? previous : undefined,
    ...FIXED,
  });
