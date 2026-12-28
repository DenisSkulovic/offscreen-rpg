// The public surface of `.`: the services that read and change a Library. The tools are
// `./agent-tools`.
export { createLibraryServices } from './library.module.js';
export type { LibraryReadingService } from './reading/library-reading.service.js';
export type {
  LiveDocument,
  PublishedChanges,
} from './reading/library-reading.types.js';
export type { LibraryChangeService } from './changes/library-change.service.js';
export type {
  ChangeProblem,
  EditionProblem,
  LibraryChanges,
  LibraryCheck,
  ReplacementProblem,
  ManagedLibrary,
} from './changes/library-change.types.js';
