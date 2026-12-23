import { z } from 'zod';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  allow,
  inSnapshot,
  libraryArgument,
  refuse,
  scopeOf,
  type LibraryToolsOptions,
} from './library-scope.js';

const content = createDocumentCollectionServices();

const SEARCH_LIMIT = 20;
const EXCERPT_UNITS = 200;

const searchOutput = z.object({
  matches: z.array(
    z.object({
      path: z.string(),
      version: z.string(),
      line: z.number().nullable(),
      excerpt: z.string(),
    }),
  ),
  incomplete: z.literal(true).optional(),
});

/** The matching line (or the first line of a lead) of a document, bounded. */
const excerptOf = (text: string, line: number | null): string => {
  const lines = text.split('\n');
  const chosen =
    line === null ? lines.find((l) => l.trim() !== '') : lines[line - 1];
  return (chosen ?? '').slice(0, EXCERPT_UNITS);
};

export function searchTool(options: LibraryToolsOptions): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'library_search',
      description:
        'Lexical search of the Library documents. Each match names the document path, its version and the line. No matches is an empty list, which does not prove the fact is absent.',
      kind: 'read',
      inputSchema: z.strictObject({
        query: z
          .string()
          .min(1)
          .max(1000)
          .describe('Words to look for in the text of the documents.'),
        library: libraryArgument,
      }),
      outputSchema: searchOutput,
      maxInputBytes: 4096,
      maxOutputBytes: 32 * 1024,
    },
    (input) =>
      inSnapshot(options.db, async (tx) => {
        const ref = scopeOf(options, input.library);
        const result = await content.search.searchDocumentsAt(tx, ref, {
          query: input.query,
          mode: 'content',
          limit: SEARCH_LIMIT,
        });
        if (result.kind !== 'ok') {
          return refuse(result.kind);
        }
        const matches = [];
        for (const item of result.items) {
          const read = await content.reading.readDocumentAt(tx, {
            ref,
            documentId: item.documentId,
            versionId: item.versionId,
            authorize: allow,
          });
          matches.push({
            path: item.path,
            version: item.versionId,
            line: item.line,
            excerpt: read.kind === 'ok' ? excerptOf(read.text, item.line) : '',
          });
        }
        return {
          matches,
          ...(result.incomplete === true ? { incomplete: true as const } : {}),
        };
      }),
  );
}
