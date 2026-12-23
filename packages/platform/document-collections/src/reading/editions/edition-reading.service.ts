import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
  type FileEntry,
  type FileStat,
  type ListOptions,
} from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import {
  NOT_AVAILABLE,
  type NotAvailable,
} from '../../operations/operation.types.js';
import { isSerializationFailure } from '../../operations/serialization.rules.js';
import { normalizeMaskedIds, type MaskRefusal } from '../masks/mask.rules.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import {
  toDocumentPage,
  withoutDigests,
} from '../../versions/document-listing.mapper.js';
import type {
  DocumentFilter,
  DocumentVersionRepository,
} from '../../versions/document-version.repository.js';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type {
  DocumentPage,
  DocumentRead,
  DocumentSelection,
  EditionRef,
  ExactAuthorize,
  ExactDocument,
} from '../../versions/edition.types.js';
import { clampLimit, MAX_PAGE, splitPage } from '../../versions/page.rules.js';
import {
  toBasename,
  toFileEntries,
  toLogicalPath,
} from './file-entries.mapper.js';
import {
  clampHistoryLimit,
  isHistoryCursor,
  isReadableDocumentId,
} from './history.rules.js';

export interface ExactListInput {
  readonly ref: EditionRef;
  readonly afterPath?: string;
  readonly limit?: number;
  /** Documents to leave out before paging (DC-100); at most MAX_MASKED_DOCUMENTS. */
  readonly maskedDocumentIds?: ReadonlySet<string>;
  readonly authorize: ExactAuthorize;
}

/** A path listing: the document at one exact path, or the documents under a path prefix. */
export interface PathListing {
  readonly ref: EditionRef;
  readonly path?: string;
  readonly pathPrefix?: string;
  readonly afterPath?: string;
  readonly limit?: number;
  readonly authorize: ExactAuthorize;
}

export interface DocumentHistoryVersion {
  readonly documentId: string;
  readonly versionId: string;
  readonly fromEdition: number;
  readonly toEdition: number | null;
  readonly path: string;
  readonly title: string;
}

export type DocumentHistoryResult =
  | {
      readonly kind: 'ok';
      readonly versions: readonly DocumentHistoryVersion[];
      /** Pass as `beforeEdition` for the next (older) page. */
      readonly nextBeforeEdition?: number;
    }
  | NotAvailable
  | { readonly kind: 'invalid-cursor' }
  | { readonly kind: 'invalid-query'; readonly reason: MaskRefusal };

export interface HistoryOptions {
  readonly authorize: ExactAuthorize;
  readonly beforeEdition?: number | undefined;
  readonly limit?: number | undefined;
  /** A masked document is not available, exactly like a missing one (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
}

/** One document version on either side of an edition boundary. */
interface VersionAt {
  readonly versionId: string;
  readonly path: string;
}

/** A document whose version ended, started or was replaced at an edition. */
export interface EditionChange {
  readonly documentId: string;
  /** The version that ended at the edition; null for a document added there. */
  readonly before: VersionAt | null;
  /** The version that started at the edition; null for a document removed there. */
  readonly after: VersionAt | null;
}

/** At most this many versions per metadata lookup (the overlay mask bound). */
const MAX_METADATA_VERSIONS = 5000;

/** A document and the exact version of it the caller recorded. */
export interface VersionOfDocument {
  readonly documentId: string;
  readonly versionId: string;
}

/** The metadata of one exact document version. */
export interface PinnedMetadata {
  readonly versionId: string;
  readonly title: string;
  readonly labels: string[];
}

/** One file a read returned. */
export interface ReadFile {
  readonly documentId: string;
  readonly path: string;
  readonly text: string;
}

/**
 * A consumer's admitted reads of one exact edition, in the consumer's transaction: documents,
 * paths, files, history, the delta and pinned metadata.
 */
export class EditionReadingService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'existsWithPredecessor' | 'findCreatedAt'
    >,
    private readonly versions: DocumentVersionRepository,
    private readonly texts: Pick<DocumentTextService, 'readLive' | 'readBody'>,
  ) {}

  async readDocumentAt(
    tx: Tx,
    input: DocumentSelection & {
      readonly ref: EditionRef;
      readonly authorize: ExactAuthorize;
    },
  ): Promise<DocumentRead> {
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    return this.texts.readLive(tx, input.ref, input);
  }

  async listDocumentsAt(
    tx: Tx,
    input: ExactListInput,
  ): Promise<
    | DocumentPage<ExactDocument>
    | NotAvailable
    | { readonly kind: 'invalid-query'; readonly reason: MaskRefusal }
  > {
    const masked = normalizeMaskedIds(input.maskedDocumentIds);
    if (!masked.ok) {
      return { kind: 'invalid-query', reason: masked.reason };
    }
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    return this.listPage(
      tx,
      input.ref,
      { afterPath: input.afterPath, excluded: masked.ids },
      input.limit,
    );
  }

  /**
   * The live documents at an exact edition narrowed by path (DC-102), in path order, a page at
   * a time. The caller authorizes (DC-47); the prefix is matched literally.
   */
  async listDocumentsByPathAt(
    tx: Tx,
    input: PathListing,
  ): Promise<DocumentPage | NotAvailable> {
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    const { path, pathPrefix, afterPath } = input;
    const page = await this.listPage(
      tx,
      input.ref,
      { path, pathPrefix, afterPath },
      input.limit,
    );
    return withoutDigests(page);
  }

  /**
   * Versions of one document that began at or before `scope.edition`, newest first, keyset
   * on `from_edition`. Authorize first, then the exact edition must exist; a later edition
   * never leaks into a past scope. Runs in the caller's transaction when given one.
   */
  async readDocumentHistory(
    executor: Db | Tx,
    scope: EditionRef,
    documentId: string,
    options: HistoryOptions,
  ): Promise<DocumentHistoryResult> {
    const { beforeEdition } = options;
    if (!isHistoryCursor(beforeEdition)) {
      return { kind: 'invalid-cursor' };
    }
    const masked = normalizeMaskedIds(options.maskedDocumentIds);
    if (!masked.ok) {
      return { kind: 'invalid-query', reason: masked.reason };
    }
    const read = async (tx: Tx): Promise<DocumentHistoryResult> => {
      await options.authorize(tx);
      if (!(await this.editions.exists(tx, scope))) {
        return NOT_AVAILABLE;
      }
      if (!isReadableDocumentId(documentId, masked.ids)) {
        return NOT_AVAILABLE;
      }
      return this.readHistoryPage(tx, scope, documentId, options);
    };
    return 'rollback' in executor
      ? read(executor)
      : executor.transaction((tx) => read(tx));
  }

  /**
   * The documents changed by `ref.edition` against the edition before it, in document-id order
   * after `afterDocumentId`, at most `limit` (1 to 100; ask one more than a page to learn
   * whether another follows). Ids and paths only. Runs in the caller's transaction, which has
   * authorized the read; `not-available` when either edition does not exist.
   */
  async readEditionChanges(
    tx: Tx,
    ref: EditionRef,
    page: {
      readonly afterDocumentId?: string | undefined;
      readonly limit: number;
    },
  ): Promise<
    { readonly kind: 'ok'; readonly changes: EditionChange[] } | NotAvailable
  > {
    if (!(await this.editions.existsWithPredecessor(tx, ref))) {
      return NOT_AVAILABLE;
    }
    const fetch = Math.min(Math.max(Math.floor(page.limit) || 1, 1), MAX_PAGE);
    const rows = await this.versions.listChanges(
      tx,
      ref,
      page.afterDocumentId,
      fetch,
    );
    return {
      kind: 'ok',
      changes: rows.map((row) => ({
        documentId: row.documentId,
        before: this.toVersionAt(row.beforeVersionId, row.beforePath),
        after: this.toVersionAt(row.afterVersionId, row.afterPath),
      })),
    };
  }

  /**
   * Title and labels of each given document version that is live at `ref`, keyed by document
   * id and carrying the version id it resolved, so a caller confirms the exact pair it asked
   * for. A pair whose version is missing, belongs to another document or is not live at that
   * exact edition of that collection is absent: the caller decides what an absent pair means.
   * Nothing outside `ref` is read. Runs in the caller's transaction, which has authorized it.
   */
  async readVersionMetadata(
    tx: Tx,
    ref: EditionRef,
    pairs: readonly VersionOfDocument[],
  ): Promise<Map<string, PinnedMetadata>> {
    if (pairs.length > MAX_METADATA_VERSIONS) {
      throw new RangeError(
        `readVersionMetadata: more than ${String(MAX_METADATA_VERSIONS)} versions`,
      );
    }
    if (pairs.length === 0) {
      return new Map();
    }
    const wanted = new Set(pairs.map((pair) => this.toPairKey(pair)));
    const rows = await this.versions.listMetadata(tx, ref, [
      ...new Set(pairs.map((pair) => pair.versionId)),
    ]);
    return new Map(
      rows
        .filter((row) => wanted.has(this.toPairKey(row)))
        .map((row) => [
          row.documentId,
          { versionId: row.versionId, title: row.title, labels: row.labels },
        ]),
    );
  }

  async readFile(tx: Tx, ref: EditionRef, path: string): Promise<ReadFile> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new FileNotFoundError(path);
    }
    const file = await this.findFile(tx, ref, logical);
    if (file !== undefined) {
      const text = await this.texts.readBody(tx, ref.collectionId, file.textId);
      return { documentId: file.documentId, path: logical, text };
    }
    if (await this.isDirectory(tx, ref, logical)) {
      throw new IsDirectoryError(path);
    }
    throw new FileNotFoundError(path);
  }

  async fileExists(tx: Tx, ref: EditionRef, path: string): Promise<boolean> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      return false;
    }
    if ((await this.findFile(tx, ref, logical)) !== undefined) {
      return true;
    }
    return this.isDirectory(tx, ref, logical);
  }

  async statFile(tx: Tx, ref: EditionRef, path: string): Promise<FileStat> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new FileNotFoundError(path);
    }
    const file = await this.findFile(tx, ref, logical);
    if (file !== undefined) {
      const modifiedAt = new Date(file.modifiedAt);
      return {
        name: toBasename(logical),
        path: `/${logical}`,
        type: 'file',
        size: file.utf8Bytes,
        createdAt: modifiedAt,
        modifiedAt,
      };
    }
    if (!(await this.isDirectory(tx, ref, logical))) {
      throw new FileNotFoundError(path);
    }
    return this.statDirectory(tx, ref, logical);
  }

  async readDirectory(
    tx: Tx,
    ref: EditionRef,
    path: string,
    options?: ListOptions,
  ): Promise<FileEntry[]> {
    const logical = toLogicalPath(path);
    if (logical === undefined) {
      throw new DirectoryNotFoundError(path);
    }
    if ((await this.findFile(tx, ref, logical)) !== undefined) {
      throw new NotDirectoryError(path);
    }
    const rows = await this.versions.listUnder(tx, ref, logical);
    if (logical !== '' && rows.length === 0) {
      throw new DirectoryNotFoundError(path);
    }
    return toFileEntries(rows, logical, options);
  }

  /**
   * Runs `read` in one repeatable-read transaction, retrying the whole transaction once when
   * PostgreSQL reports a serialization failure. A second failure is thrown.
   */
  async readSnapshot<T>(db: Db, read: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.openSnapshot(db, read);
    } catch (error) {
      if (!isSerializationFailure(error)) {
        throw error;
      }
      return this.openSnapshot(db, read);
    }
  }

  private openSnapshot<T>(db: Db, read: (tx: Tx) => Promise<T>): Promise<T> {
    return db.transaction(read, { isolationLevel: 'repeatable read' });
  }

  private toVersionAt(
    versionId: string | null,
    path: string | null,
  ): VersionAt | null {
    return versionId === null || path === null ? null : { versionId, path };
  }

  private toPairKey(pair: VersionOfDocument): string {
    return `${pair.documentId}/${pair.versionId}`;
  }

  /** One keyset page over an edition's documents, ordered by path (C collation). */
  private async listPage(
    tx: Tx,
    ref: EditionRef,
    filter: DocumentFilter,
    limit: number | undefined,
  ): Promise<DocumentPage<ExactDocument>> {
    const size = clampLimit(limit);
    const rows = await this.versions.listPage(tx, ref, filter, size + 1);
    return toDocumentPage(rows, size);
  }

  private async readHistoryPage(
    tx: Tx,
    scope: EditionRef,
    documentId: string,
    { beforeEdition, limit }: HistoryOptions,
  ): Promise<DocumentHistoryResult> {
    const size = clampHistoryLimit(limit);
    const rows = await this.versions.listHistory(tx, {
      collectionId: scope.collectionId,
      documentId,
      upToEdition: scope.edition,
      beforeEdition,
      fetch: size + 1,
    });
    // A first page with no version: the document is not in this collection at `scope` (DC-42).
    if (rows.length === 0 && beforeEdition === undefined) {
      return NOT_AVAILABLE;
    }
    const { page, continueAfter } = splitPage(rows, size);
    return {
      kind: 'ok',
      versions: page,
      ...(continueAfter === undefined
        ? {}
        : { nextBeforeEdition: continueAfter.fromEdition }),
    };
  }

  /** The root is never a file. */
  private async findFile(tx: Tx, ref: EditionRef, logical: string) {
    return logical === ''
      ? undefined
      : this.versions.findFile(tx, ref, logical);
  }

  /** A directory exists when any document of the edition lies under it; the root always does. */
  private async isDirectory(
    tx: Tx,
    ref: EditionRef,
    logical: string,
  ): Promise<boolean> {
    return logical === '' || this.versions.hasUnder(tx, ref, `${logical}/`);
  }

  private async statDirectory(
    tx: Tx,
    ref: EditionRef,
    logical: string,
  ): Promise<FileStat> {
    const stamp = new Date((await this.editions.findCreatedAt(tx, ref)) ?? 0);
    return {
      name: toBasename(logical),
      path: logical === '' ? '/' : `/${logical}`,
      type: 'directory',
      size: 0,
      createdAt: stamp,
      modifiedAt: stamp,
    };
  }
}
