import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { z } from 'zod';
import { PATHS_INPUT_BYTES } from '../story/story-limits.types.js';
import type { StoryTool, ToolScope } from '../tools/story-tool.types.js';
import { libraryArgument } from './library-list.tool.js';
import { documentPathArgument } from './library-read.tool.js';
import type { StorytellerLibraryService } from './storyteller-library.service.js';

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

/** `library_history` (SP-55). */
export class LibraryHistoryTool implements StoryTool {
  constructor(
    private readonly library: Pick<StorytellerLibraryService, 'readVersions'>,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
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
          maxInputBytes: PATHS_INPUT_BYTES,
          maxOutputBytes: 32 * 1024,
        },
        (input) => this.library.readVersions(scope, input),
      ),
    ]);
  }
}
