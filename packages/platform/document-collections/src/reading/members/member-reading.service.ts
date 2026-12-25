import type { Db, Tx } from '@offscreen/db';
import { NOT_AVAILABLE } from '../../operations/operation.types.js';
import type { Actor, NotAvailable } from '../../operations/operation.types.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import { windowUtf16 } from '../../texts/range.rules.js';
import type { TextWindow } from '../../texts/range.rules.js';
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
  DocumentSummary,
  EditionRef,
  ExactDocument,
} from '../../versions/edition.types.js';
import { clampLimit, splitPage } from '../../versions/page.rules.js';
import { decodePathCursor, encodePathCursor } from './path-cursor.rules.js';
import type { ReadAccessRepository } from './read-access.repository.js';
import { canRead } from './read-access.rules.js';

export interface MemberHistoryVersion {
  readonly versionId: string;
  readonly fromEdition: number;
  readonly toEdition: number | null;
  readonly path: string;
  readonly title: string;
}

export interface MemberHistoryInput {
  readonly collectionId: string;
  readonly documentId: string;
  readonly beforeEdition?: number;
  readonly limit?: number;
}

export interface DocumentListInput {
  readonly ref: EditionRef;
  readonly afterPath?: string | undefined;
  readonly limit?: number | undefined;
}

export interface PreviewPageInput {
  readonly ref: EditionRef;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

export interface PreviewDocumentInput {
  readonly ref: EditionRef;
  readonly documentId: string;
  readonly versionId?: string | undefined;
  readonly start?: number | undefined;
  readonly end?: number | undefined;
}

/** One window of a document, and where the next one starts when text follows. */
export type DocumentPreview =
  | (Extract<TextWindow, { readonly kind: 'ok' }> &
      EditionRef & {
        readonly documentId: string;
        readonly versionId: string;
        readonly path: string;
      })
  | Exclude<TextWindow, { readonly kind: 'ok' }>
  | NotAvailable;

/** What a current member may see now, each read in a transaction that holds the member row. */
export class MemberReadingService {
  constructor(
    private readonly access: ReadAccessRepository,
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'findCurrent'
    >,
    private readonly versions: Pick<
      DocumentVersionRepository,
      'listPage' | 'listHistory'
    >,
    private readonly texts: Pick<DocumentTextService, 'readLive'>,
  ) {}

  async readCurrentEdition(
    db: Db,
    actor: Actor,
    collectionId: string,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly edition: number;
        readonly title: string;
        readonly createdAt: string;
      }
    | NotAvailable
  > {
    return await this.readAsMember(db, actor, collectionId, async (tx) => {
      const row = await this.editions.findCurrent(tx, collectionId);
      return row === undefined
        ? NOT_AVAILABLE
        : { kind: 'ok' as const, ...row };
    });
  }

  /** A document's retained versions, newest first, keyset on `from_edition`. */
  async listDocumentHistory(
    db: Db,
    actor: Actor,
    input: MemberHistoryInput,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly versions: readonly MemberHistoryVersion[];
        readonly nextBeforeEdition?: number;
      }
    | NotAvailable
  > {
    const { collectionId, documentId, beforeEdition } = input;
    return await this.readAsMember(db, actor, collectionId, async (tx) => {
      const limit = clampLimit(input.limit);
      const rows = await this.versions.listHistory(tx, {
        collectionId,
        documentId,
        beforeEdition,
        fetch: limit + 1,
      });
      // A first page with no version: the document is not in this collection (DC-112).
      if (rows.length === 0 && beforeEdition === undefined) {
        return NOT_AVAILABLE;
      }
      const { page, continueAfter } = splitPage(rows, limit);
      return {
        kind: 'ok' as const,
        versions: page.map(({ documentId: _, ...version }) => version),
        ...(continueAfter === undefined
          ? {}
          : { nextBeforeEdition: continueAfter.fromEdition }),
      };
    });
  }

  /** Keyset page over the edition's documents, ordered by path (C collation). */
  async listDocuments(
    db: Db,
    actor: Actor,
    { ref, afterPath, limit }: DocumentListInput,
  ): Promise<DocumentPage | NotAvailable> {
    return await this.readAsMember(db, actor, ref.collectionId, async (tx) => {
      if (!(await this.editions.exists(tx, ref))) {
        return NOT_AVAILABLE;
      }
      const page = await this.listPage(tx, ref, { afterPath }, limit);
      return withoutDigests(page);
    });
  }

  /** Full text, or a UTF-16 code-unit range `[start, end)`; never truncated silently. */
  async readDocument(
    db: Db,
    actor: Actor,
    input: DocumentSelection & { readonly ref: EditionRef },
  ): Promise<DocumentRead> {
    const { ref } = input;
    return await this.readAsMember(db, actor, ref.collectionId, async (tx) => {
      if (!(await this.editions.exists(tx, ref))) {
        return NOT_AVAILABLE;
      }
      return await this.texts.readLive(tx, ref, input);
    });
  }

  /** A metadata page of one exact ordinary edition, with an opaque cursor. */
  async previewDocuments(
    db: Db,
    actor: Actor,
    { ref, cursor, limit }: PreviewPageInput,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly collectionId: string;
        readonly edition: number;
        readonly items: readonly DocumentSummary[];
        readonly nextCursor?: string;
      }
    | { readonly kind: 'invalid_cursor' }
    | NotAvailable
  > {
    const view = [ref.collectionId, ref.edition];
    const afterPath =
      cursor === undefined ? undefined : decodePathCursor(view, cursor);
    if (cursor !== undefined && afterPath === undefined) {
      return { kind: 'invalid_cursor' };
    }
    const page = await this.listDocuments(db, actor, {
      ref,
      afterPath,
      limit,
    });
    if (page.kind !== 'ok') {
      return page;
    }
    return {
      kind: 'ok',
      ...ref,
      items: page.documents,
      ...(page.nextAfterPath === undefined
        ? {}
        : { nextCursor: encodePathCursor(view, page.nextAfterPath) }),
    };
  }

  /** A bounded range of one document at an exact ordinary edition. */
  async previewDocument(
    db: Db,
    actor: Actor,
    input: PreviewDocumentInput,
  ): Promise<DocumentPreview> {
    const { ref, documentId, versionId } = input;
    const read = await this.readDocument(db, actor, {
      ref,
      documentId,
      versionId,
    });
    if (read.kind !== 'ok') {
      return read;
    }
    const window = windowUtf16(read.text, input.start, input.end);
    if (window.kind !== 'ok') {
      return window;
    }
    return {
      ...window,
      ...ref,
      documentId: read.documentId,
      versionId: read.versionId,
      path: read.path,
    };
  }

  /**
   * A current member's read: one read-committed transaction whose first act is the shared
   * member-row lock.
   */
  private async readAsMember<T>(
    db: Db,
    actor: Actor,
    collectionId: string,
    read: (tx: Tx) => Promise<T>,
  ): Promise<T | NotAvailable> {
    return await db.transaction(async (tx) => {
      if (!(await this.admits(tx, actor, collectionId))) {
        return NOT_AVAILABLE;
      }
      return await read(tx);
    });
  }

  private async admits(
    tx: Tx,
    actor: Actor,
    collectionId: string,
  ): Promise<boolean> {
    const root = await this.access.findRoot(tx, collectionId);
    if (root?.mode !== 'ordinary') {
      return false;
    }
    const role = await this.access.lockMemberRole(
      tx,
      collectionId,
      actor.userId,
    );
    return canRead(root, role);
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
}
