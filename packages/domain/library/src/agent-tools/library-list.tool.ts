import type { LibraryToolsService } from './library-tools.service.js';
import type { LibraryTool } from './library-tools.types.js';

export class LibraryListTool implements LibraryTool {
  constructor(readonly library: Pick<LibraryToolsService, 'listDocuments'>) {}

  bind(): ReturnType<LibraryTool['bind']> {
    return Promise.resolve([]);
  }
}
