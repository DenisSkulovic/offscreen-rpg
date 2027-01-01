import type { LibraryReadingService } from '../reading/library-reading.service.js';
import { LibraryHistoryTool } from './library-history.tool.js';
import { LibraryListTool } from './library-list.tool.js';
import { LibraryReadTool } from './library-read.tool.js';
import { LibrarySearchTool } from './library-search.tool.js';
import { LibraryToolsService } from './library-tools.service.js';
import type {
  LibraryDocumentReading,
  LibrarySearch,
  LibrarySnapshot,
  LibraryTool,
} from './library-tools.types.js';

/** Creates the four tools of a Library, in the order a model is told of them (LIB-17). */
export function createLibraryTools(
  documents: LibraryDocumentReading,
  search: LibrarySearch,
  reading: Pick<
    LibraryReadingService,
    'findDocument' | 'readVersion' | 'readBegunVersion' | 'listVersions'
  >,
  snapshot: LibrarySnapshot,
): readonly LibraryTool[] {
  const tools = new LibraryToolsService(documents, search, reading, snapshot);
  return [
    new LibraryListTool(tools),
    new LibrarySearchTool(tools),
    new LibraryReadTool(tools),
    new LibraryHistoryTool(tools),
  ];
}
