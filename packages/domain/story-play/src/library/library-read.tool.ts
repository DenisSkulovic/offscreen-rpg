import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { cutPage, MAX_PAGE_BYTES } from '../tools/paged-text.rules.js';
import { offsetArgument, PAGED } from '../tools/paged-text.schema.js';
import { PATHS_INPUT_BYTES } from '../story/story-limits.types.js';
import type { StoryTool, ToolScope } from '../tools/story-tool.types.js';
import { libraryArgument } from './library-list.tool.js';
import type { StorytellerLibraryService } from './storyteller-library.service.js';

export const documentPathArgument = z
  .string()
  .min(1)
  .max(1000)
  .describe(
    'The Library path of the document, as library_list or library_search gives it.',
  );

const readOutput = z.object({
  path: z.string(),
  version: z.string(),
  text: z.string(),
  next: z.number().optional(),
});

/** `library_read` (SP-55, SP-232). */
export class LibraryReadTool implements StoryTool {
  constructor(
    private readonly library: Pick<StorytellerLibraryService, 'readDocument'>,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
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
          maxInputBytes: PATHS_INPUT_BYTES,
          maxOutputBytes: MAX_PAGE_BYTES,
        },
        async (input) => {
          const { path, version, text } = await this.library.readDocument(
            scope,
            input,
          );
          return { path, version, ...cutPage(text, input.offset) };
        },
      ),
    ]);
  }
}
