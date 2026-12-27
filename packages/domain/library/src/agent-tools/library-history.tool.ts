import type { LibraryToolsService } from './library-tools.service.js';
import type { LibraryTool } from './library-tools.types.js';

export class LibraryHistoryTool implements LibraryTool {
  constructor(readonly library: Pick<LibraryToolsService, 'readVersions'>) {}

  bind(): ReturnType<LibraryTool['bind']> {
    return Promise.resolve([]);
  }
}
