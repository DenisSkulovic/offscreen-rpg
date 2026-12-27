import type { LibraryReading } from '../reading/library-reading.types.js';

/** A version of a document: what the edition it began at wrote. */
interface Version {
  readonly id: string;
  readonly path: string;
  readonly from: number;
  /** Null when the version is a removal; undefined when its text cannot be read. */
  readonly text?: string | null;
  /** `<id>@<from>` where the test names none. */
  readonly versionId?: string;
  /** `digest of <version id>` where the test names none. */
  readonly digest?: string;
}

/** The versions of each Library's documents, by collection id, in the order they were saved. */
type Libraries = Readonly<Record<string, readonly Version[]>>;

type Answered<Method extends keyof LibraryReading> = ReturnType<
  LibraryReading[Method]
>;

/** Declared for its specification; no read is built yet. */
export class MemoryLibraryReading implements LibraryReading {
  constructor(
    readonly libraries: Libraries,
    readonly pageAtMost = Infinity,
  ) {}

  listDocumentsAt(): Answered<'listDocumentsAt'> {
    return Promise.reject(new Error('not built'));
  }

  listDocumentsByPathAt(): Answered<'listDocumentsByPathAt'> {
    return Promise.reject(new Error('not built'));
  }

  readDocumentAt(): Answered<'readDocumentAt'> {
    return Promise.reject(new Error('not built'));
  }

  readDocumentHistory(): Answered<'readDocumentHistory'> {
    return Promise.reject(new Error('not built'));
  }

  readEditionChanges(): Answered<'readEditionChanges'> {
    return Promise.reject(new Error('not built'));
  }
}
