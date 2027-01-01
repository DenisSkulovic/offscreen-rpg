import { CaseCatalogService } from './cases/case-catalog.service.js';
import { CaseFolderClient } from './cases/case-folder.client.js';

export interface EvaluationServices {
  readonly caseCatalog: CaseCatalogService;
}

/** Creates the services over one `content` folder. */
export function createEvaluationServices(
  contentFolder: string,
): EvaluationServices {
  return {
    caseCatalog: new CaseCatalogService(new CaseFolderClient(contentFolder)),
  };
}
