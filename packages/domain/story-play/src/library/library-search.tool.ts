import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { PATHS_INPUT_BYTES } from '../story/story-limits.types.js';
import type { StoryTool, ToolScope } from '../tools/story-tool.types.js';
import { libraryArgument } from './library-list.tool.js';
import type { StorytellerLibraryService } from './storyteller-library.service.js';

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

/** `library_search` (SP-56). */
export class LibrarySearchTool implements StoryTool {
  constructor(
    private readonly library: Pick<
      StorytellerLibraryService,
      'searchDocuments'
    >,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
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
          maxInputBytes: PATHS_INPUT_BYTES,
          maxOutputBytes: 32 * 1024,
        },
        (input) => this.library.searchDocuments(scope, input),
      ),
    ]);
  }
}
