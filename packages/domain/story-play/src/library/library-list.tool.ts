import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import type { StoryTool, ToolScope } from '../tools/story-tool.types.js';
import type { LibraryService } from './library.service.js';

/** SP-229: the arguments the Library tools share. */
export const libraryArgument = z
  .string()
  .max(200)
  .describe(
    "A reference Library's name, as listed under References. Omit for this story's own Library.",
  )
  .optional();

/** SP-232: what one call of a Library tool takes: every argument at its own limit fits. */
export const LIBRARY_INPUT_BYTES = 16 * 1024;

const listOutput = z.object({
  entries: z.array(z.object({ path: z.string(), version: z.string() })),
  next: z.string().optional(),
});

/** `library_list` (SP-54, SP-55). */
export class LibraryListTool implements StoryTool {
  constructor(
    private readonly library: Pick<LibraryService, 'listDocuments'>,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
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
          maxInputBytes: LIBRARY_INPUT_BYTES,
          maxOutputBytes: 32 * 1024,
        },
        (input) => this.library.listDocuments(scope, input),
      ),
    ]);
  }
}
