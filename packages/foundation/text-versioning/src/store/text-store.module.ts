import { StoredTextRepository } from './stored-text.repository.js';
import { TextStoreService } from './text-store.service.js';
import { createTextEncoding } from '../index.js';

/** Creates the store; its operations run on the executor or transaction the caller gives them. */
export function createTextStore(): TextStoreService {
  return new TextStoreService(new StoredTextRepository(), createTextEncoding());
}
