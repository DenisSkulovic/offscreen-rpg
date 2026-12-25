import { createTextStore } from '@offscreen/text-versioning/store';
import { DocumentTextService } from '../../src/texts/document-text.service.js';
import { SearchTextRepository } from '../../src/texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../src/versions/document-version.repository.js';

/** The service of texts over the real store, whose statements a case scripts. */
export function makeTextService(): DocumentTextService {
  return new DocumentTextService(
    new SearchTextRepository(),
    new DocumentVersionRepository(),
    createTextStore(),
  );
}
