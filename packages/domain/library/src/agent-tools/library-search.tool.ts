import type { LibraryToolsService } from './library-tools.service.js';
import type { LibraryTool } from './library-tools.types.js';

export class LibrarySearchTool implements LibraryTool {
  constructor(readonly library: Pick<LibraryToolsService, 'searchDocuments'>) {}

  bind(): ReturnType<LibraryTool['bind']> {
    return Promise.resolve([]);
  }
}
