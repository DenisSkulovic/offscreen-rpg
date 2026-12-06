// Story Play exports the member-facing archive reads only; admission, fence, working
// custody and content operations are internal and reached by relative import in tests
// (WVW-07 CHANGE "Not exported"). The tables are public at `./db`.
export {
  readArchive,
  readArchiveDocument,
  readArchiveEntry,
  readDocumentHistory,
} from './archive/read.js';
export type { ArchiveEntry, ArchivePassage } from './archive/read.js';
