import { z } from 'zod';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { searchTool } from './library-search.js';
import { MAX_PAGE_BYTES, offsetArgument, PAGED, pageOf } from './page.js';
import {
  allow,
  documentAt,
  documentPathArgument,
  inSnapshot,
  libraryArgument,
  refuse,
  scopeOf,
  versionsOf,
  type LibraryToolsOptions,
} from './library-scope.js';

const content = createDocumentCollectionServices();

export type { LibraryToolsOptions } from './library-scope.js';

const LIST_PAGE = 50;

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
        library: libraryArgument,
        prefix: z
          .string()
          .max(1000)
          .describe(
            'Only documents whose path starts with this, for example "characters/".',
          )
          .optional(),
        cursor: z
          .string()
          .max(1000)
          .describe('The next value of the previous page of this listing.')
          .optional(),
      }),
      outputSchema: listOutput,
      maxOutputBytes: 32 * 1024,
    },
    (input) =>
      inSnapshot(options.db, async (tx) => {
        const page = await content.reading.listDocumentsByPathAt(tx, {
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
  next: z.number().optional(),
});

function readTool(options: LibraryToolsOptions): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'library_read',
      description: `Read a Library document exactly: its text and version. A version reads an earlier version of it. ${PAGED}`,
      kind: 'read',
      inputSchema: z.strictObject({
        path: documentPathArgument,
        library: libraryArgument,
        version: z
          .string()
          .max(200)
          .describe(
            'A version id from library_history. Omit for the current version.',
          )
          .optional(),
        offset: offsetArgument,
      }),
      outputSchema: readOutput,
      maxOutputBytes: MAX_PAGE_BYTES,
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
        const read = await content.reading.readDocumentAt(tx, {
          ref:
            chosen === undefined
              ? ref
              : { collectionId: ref.collectionId, edition: chosen.fromEdition },
          documentId: current.documentId,
          versionId: chosen?.versionId ?? current.versionId,
          authorize: allow,
        });
        return read.kind === 'ok'
          ? {
              path: read.path,
              version: read.versionId,
              ...pageOf(read.text, input.offset),
            }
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
      description: 'The versions of a Library document so far, oldest first.',
      kind: 'read',
      inputSchema: z.strictObject({
        path: documentPathArgument,
        library: libraryArgument,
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
