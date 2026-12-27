import type { LibraryReadingService } from '../reading/library-reading.service.js';
import type {
  LibraryDocumentReading,
  LibrarySearch,
  LibrarySnapshot,
  LibraryToolScope,
} from './library-tools.types.js';

interface Named {
  readonly library?: string | undefined;
}

export class LibraryToolsService {
  constructor(
    readonly documents: LibraryDocumentReading,
    readonly search: LibrarySearch,
    readonly reading: Pick<
      LibraryReadingService,
      'findDocument' | 'findEditionVersions'
    >,
    readonly snapshot: LibrarySnapshot,
  ) {}

  listDocuments(
    _scope: LibraryToolScope,
    _input: Named & {
      readonly prefix?: string | undefined;
      readonly cursor?: string | undefined;
    },
  ): Promise<{
    entries: { path: string; version: string }[];
    next?: string;
  }> {
    return Promise.reject(new Error('not built'));
  }

  readDocument(
    _scope: LibraryToolScope,
    _input: Named & {
      readonly path: string;
      readonly version?: string | undefined;
    },
  ): Promise<{ path: string; version: string; text: string }> {
    return Promise.reject(new Error('not built'));
  }

  searchDocuments(
    _scope: LibraryToolScope,
    _input: Named & { readonly query: string },
  ): Promise<{
    matches: {
      path: string;
      version: string;
      line: number | null;
      excerpt: string;
    }[];
    incomplete?: true;
  }> {
    return Promise.reject(new Error('not built'));
  }

  readVersions(
    _scope: LibraryToolScope,
    _input: Named & { readonly path: string },
  ): Promise<{
    versions: {
      version: string;
      fromEdition: number;
      path: string;
      title: string;
    }[];
  }> {
    return Promise.reject(new Error('not built'));
  }
}
