import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import type { LibraryToolsService } from './library-tools.service.js';
import {
  ANSWER_BYTES,
  CALL_INPUT_BYTES,
  type LibraryTool,
  type LibraryToolScope,
} from './library-tools.types.js';

/** LIB-25: the argument the Library tools share. */
export const libraryArgument = z
  .string()
  .max(200)
  .describe(
    "A reference Library's name, as listed under References. Omit for this story's own Library.",
  )
  .optional();

/** The argument of a tool that answers in pages. */
export const cursorArgument = z
  .string()
  .max(1000)
  .describe('The next value of the previous page of this listing.')
  .optional();

const listOutput = z.object({
  entries: z.array(z.object({ path: z.string(), version: z.string() })),
  next: z.string().optional(),
});

/** `library_list` (LIB-20). */
export class LibraryListTool implements LibraryTool {
  constructor(
    private readonly library: Pick<LibraryToolsService, 'listDocuments'>,
  ) {}

  bind(scope: LibraryToolScope): Promise<LocalToolBinding[]> {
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
            cursor: cursorArgument,
          }),
          outputSchema: listOutput,
          maxInputBytes: CALL_INPUT_BYTES,
          maxOutputBytes: ANSWER_BYTES,
        },
        (input) => this.library.listDocuments(scope, input),
      ),
    ]);
  }
}
