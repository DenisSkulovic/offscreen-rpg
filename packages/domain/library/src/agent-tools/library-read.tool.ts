import type { LibraryToolsService } from './library-tools.service.js';
import type { LibraryTool } from './library-tools.types.js';

export class LibraryReadTool implements LibraryTool {
  constructor(readonly library: Pick<LibraryToolsService, 'readDocument'>) {}

  bind(): ReturnType<LibraryTool['bind']> {
    return Promise.resolve([]);
  }
}
