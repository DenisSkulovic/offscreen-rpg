// The public surface: the services of Library, and the two rules a caller that reads Document
// Collections itself shares with them.
export { createLibraryServices } from './library.module.js';
export type { LibraryReadingService } from './reading/library-reading.service.js';
export { allowRead, chooseVersion } from './reading/library-reading.rules.js';
export type {
  LibraryReading,
  LiveDocument,
  PublishedChanges,
} from './reading/library-reading.types.js';
