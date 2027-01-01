import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { cursorArgument, libraryArgument } from './library-list.tool.js';
import { documentPathArgument } from './library-read.tool.js';
import type { LibraryToolsService } from './library-tools.service.js';
import {
  ANSWER_BYTES,
  CALL_INPUT_BYTES,
  type LibraryTool,
  type LibraryToolScope,
} from './library-tools.types.js';

const historyOutput = z.object({
  versions: z.array(
    z.object({
      fromEdition: z.number(),
      path: z.string(),
      title: z.string(),
    }),
  ),
  next: z.string().optional(),
});

/** `library_history` (LIB-22). */
export class LibraryHistoryTool implements LibraryTool {
  constructor(
    private readonly library: Pick<LibraryToolsService, 'readVersions'>,
  ) {}

  bind(scope: LibraryToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'library_history',
          description:
            'The versions of a Library document so far, newest first, each with the edition it began at as fromEdition, which library_read takes with the path you gave here, also where a version lists another. Pass next as cursor for older ones.',
          kind: 'read',
          inputSchema: z.strictObject({
            path: documentPathArgument,
            library: libraryArgument,
            cursor: cursorArgument,
          }),
          outputSchema: historyOutput,
          maxInputBytes: CALL_INPUT_BYTES,
          maxOutputBytes: ANSWER_BYTES,
        },
        (input) => this.library.readVersions(scope, input),
      ),
    ]);
  }
}
