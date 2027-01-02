import { CaseCatalogService } from './case-catalog.service.js';
import { CaseFolderClient } from './case-folder.client.js';

/** Creates the catalog over one `content` folder; it loads nothing that playing a case needs. */
export function createCaseCatalog(contentFolder: string): CaseCatalogService {
  return new CaseCatalogService(new CaseFolderClient(contentFolder));
}
