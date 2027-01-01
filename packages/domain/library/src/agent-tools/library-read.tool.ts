import {
  bindLocalTool,
  cutPage,
  maxPageBytes,
  offsetArgument,
  pagingNote,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { libraryArgument } from './library-list.tool.js';
import type { LibraryToolsService } from './library-tools.service.js';
import {
  CALL_INPUT_BYTES,
  MAX_NAMED_EDITION,
  READ_PAGE_UNITS,
  type LibraryTool,
  type LibraryToolScope,
} from './library-tools.types.js';

export const documentPathArgument = z
  .string()
  .min(1)
  .max(1000)
  .describe(
    'The Library path of the document, as library_list or library_search gives it.',
  );

const readOutput = z.object({
  path: z.string(),
  text: z.string(),
  next: z.number().optional(),
});

/** `library_read` (LIB-21, LIB-27). */
export class LibraryReadTool implements LibraryTool {
  constructor(
    private readonly library: Pick<LibraryToolsService, 'readDocument'>,
  ) {}

  bind(scope: LibraryToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'library_read',
          description: `Read a Library document exactly: its text. With fromEdition, the version of it that began at that edition. ${pagingNote(READ_PAGE_UNITS)}`,
          kind: 'read',
          inputSchema: z.strictObject({
            path: documentPathArgument,
            library: libraryArgument,
            fromEdition: z
              .number()
              .int()
              .min(0)
              .max(MAX_NAMED_EDITION)
              .describe(
                'A fromEdition of library_history. Omit for the current version.',
              )
              .optional(),
            offset: offsetArgument,
          }),
          outputSchema: readOutput,
          maxInputBytes: CALL_INPUT_BYTES,
          maxOutputBytes: maxPageBytes(READ_PAGE_UNITS),
        },
        async (input) => {
          const { path, text } = await this.library.readDocument(scope, input);
          return {
            path,
            ...cutPage(text, READ_PAGE_UNITS, input.offset),
          };
        },
      ),
    ]);
  }
}
