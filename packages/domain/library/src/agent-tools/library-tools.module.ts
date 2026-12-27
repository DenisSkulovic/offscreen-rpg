import type { LibraryReadingService } from '../reading/library-reading.service.js';
import type {
  LibraryDocumentReading,
  LibrarySearch,
  LibrarySnapshot,
  LibraryTool,
} from './library-tools.types.js';

export function createLibraryTools(
  _documents: LibraryDocumentReading,
  _search: LibrarySearch,
  _reading: Pick<LibraryReadingService, 'findDocument' | 'findEditionVersions'>,
  _snapshot: LibrarySnapshot,
): readonly LibraryTool[] {
  return [];
}
