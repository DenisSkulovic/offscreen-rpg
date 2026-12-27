import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { libraryArgument } from './library-list.tool.js';
import { documentPathArgument } from './library-read.tool.js';
import type { LibraryToolsService } from './library-tools.service.js';
import {
  CALL_INPUT_BYTES,
  type LibraryTool,
  type LibraryToolScope,
} from './library-tools.types.js';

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
            'The versions of a Library document so far, oldest first.',
          kind: 'read',
          inputSchema: z.strictObject({
            path: documentPathArgument,
            library: libraryArgument,
          }),
          outputSchema: historyOutput,
          maxInputBytes: CALL_INPUT_BYTES,
          maxOutputBytes: 32 * 1024,
        },
        (input) => this.library.readVersions(scope, input),
      ),
    ]);
  }
}
