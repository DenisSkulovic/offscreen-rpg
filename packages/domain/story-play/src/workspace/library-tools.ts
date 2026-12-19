import { z } from 'zod';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import {
  listDocumentsByPathAt,
  readDocumentAt,
} from '@offscreen/document-collections';
import { searchTool } from './library-search.js';
import {
  allow,
  documentAt,
  inSnapshot,
  refuse,
  scopeOf,
  versionsOf,
  type LibraryToolsOptions,
} from './library-scope.js';

export type { LibraryScope, LibraryToolsOptions } from './library-scope.js';

const LIST_PAGE = 50;
const MAX_READ_BYTES = 256 * 1024;

const listOutput = z.object({
  entries: z.array(z.object({ path: z.string(), version: z.string() })),
  next: z.string().optional(),
});

function listTool(options: LibraryToolsOptions): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'library_list',
      description:
        'List the Library documents by path, with the version of each. A prefix narrows the listing; pass next as cursor for the following page.',
      kind: 'read',
      inputSchema: z.strictObject({
        library: z.string().max(200).optional(),
        prefix: z.string().max(1000).optional(),
        cursor: z.string().max(1000).optional(),
      }),
      outputSchema: listOutput,
      maxOutputBytes: 32 * 1024,
    },
    (input) =>
      inSnapshot(options.db, async (tx) => {
        const page = await listDocumentsByPathAt(tx, {
          ref: scopeOf(options, input.library),
          limit: LIST_PAGE,
          authorize: allow,
          ...(input.prefix === undefined ? {} : { pathPrefix: input.prefix }),
          ...(input.cursor === undefined ? {} : { afterPath: input.cursor }),
        });
        if (page.kind !== 'ok') {
          return refuse('not-found');
        }
        return {
          entries: page.documents.map((d) => ({
            path: d.path,
            version: d.versionId,
          })),
          ...(page.nextAfterPath === undefined
            ? {}
            : { next: page.nextAfterPath }),
        };
      }),
  );
}

const readOutput = z.object({
  path: z.string(),
  version: z.string(),
  text: z.string(),
});

function readTool(options: LibraryToolsOptions): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'library_read',
      description:
        'Read a Library document exactly: its text and version. A version reads an earlier version of it.',
      kind: 'read',
      inputSchema: z.strictObject({
        path: z.string().min(1).max(1000),
        library: z.string().max(200).optional(),
        version: z.string().max(200).optional(),
      }),
      outputSchema: readOutput,
      maxOutputBytes: MAX_READ_BYTES,
    },
    (input) =>
      inSnapshot(options.db, async (tx) => {
        const ref = scopeOf(options, input.library);
        const current = await documentAt(tx, ref, input.path);
        const chosen =
          input.version === undefined
            ? undefined
            : ((await versionsOf(tx, ref, current.documentId)).find(
                (v) => v.versionId === input.version,
              ) ?? refuse('not-found'));
        const read = await readDocumentAt(tx, {
          ref:
            chosen === undefined
              ? ref
              : { collectionId: ref.collectionId, edition: chosen.fromEdition },
          documentId: current.documentId,
          versionId: chosen?.versionId ?? current.versionId,
          authorize: allow,
        });
        return read.kind === 'ok'
          ? { path: read.path, version: read.versionId, text: read.text }
          : refuse('not-found');
      }),
  );
}

const historyOutput = z.object({
  versions: z.array(
    z.object({
      version: z.string(),
      fromEdition: z.number(),
      path: z.string(),
      title: z.string(),
    }),
  ),
});

function historyTool(options: LibraryToolsOptions): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'library_history',
      description:
        'The versions of a Library document up to the base, oldest first.',
      kind: 'read',
      inputSchema: z.strictObject({
        path: z.string().min(1).max(1000),
        library: z.string().max(200).optional(),
      }),
      outputSchema: historyOutput,
      maxOutputBytes: 32 * 1024,
    },
    (input) =>
      inSnapshot(options.db, async (tx) => {
        const ref = scopeOf(options, input.library);
        const current = await documentAt(tx, ref, input.path);
        const versions = await versionsOf(tx, ref, current.documentId);
        return {
          versions: versions.map((v) => ({
            version: v.versionId,
            fromEdition: v.fromEdition,
            path: v.path,
            title: v.title,
          })),
        };
      }),
  );
}

/** `library_list`, `library_search`, `library_read` and `library_history` (SP-54 to SP-56). */
export function libraryToolBindings(
  options: LibraryToolsOptions,
): LocalToolBinding[] {
  return [
    listTool(options),
    searchTool(options),
    readTool(options),
    historyTool(options),
  ];
}
