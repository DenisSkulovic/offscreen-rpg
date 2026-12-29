import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { libraryArgument } from './library-list.tool.js';
import type { LibraryToolsService } from './library-tools.service.js';
import {
  ANSWER_BYTES,
  CALL_INPUT_BYTES,
  type LibraryTool,
  type LibraryToolScope,
} from './library-tools.types.js';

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

/** `library_search` (LIB-24). */
export class LibrarySearchTool implements LibraryTool {
  constructor(
    private readonly library: Pick<LibraryToolsService, 'searchDocuments'>,
  ) {}

  bind(scope: LibraryToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'library_search',
          description: [
            'Search of the Library documents by words.',
            'A match holds any of the words; those with more of them come first, wherever in the document they stand.',
            'A word is compared as written, apart from capital letters, and a word of 3 letters or more also finds longer words that begin with it.',
            'Give a few telling words, at most 32: names and things, not "the" or "of". For a word whose forms differ at the end, leave off its ending.',
            'Quotes, minus and OR are no operators.',
            'Each match names the document path, its version and the line.',
            'No matches is an empty list, which does not prove the fact is absent.',
            'With incomplete: matches may be missing, even all of them; search again with fewer, rarer words.',
          ].join(' '),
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
          maxInputBytes: CALL_INPUT_BYTES,
          maxOutputBytes: ANSWER_BYTES,
        },
        (input) => this.library.searchDocuments(scope, input),
      ),
    ]);
  }
}
