import type { Db } from '@offscreen/db';
import type { Actor, NotAvailable } from '../operations.js';
import { decodePathCursor, encodePathCursor } from './path-cursor.js';
import { windowUtf16 } from './range.js';
import {
  listDocuments,
  readDocument,
  type DocumentSummary,
  type EditionRef,
} from './read.js';

/** A metadata page of one exact ordinary edition, with an opaque cursor. */
export async function previewDocuments(
  db: Db,
  actor: Actor,
  input: {
    ref: EditionRef;
    cursor?: string | undefined;
    limit?: number | undefined;
  },
): Promise<
  | {
      readonly kind: 'ok';
      readonly collectionId: string;
      readonly edition: number;
      readonly items: readonly DocumentSummary[];
      readonly nextCursor?: string;
    }
  | { readonly kind: 'invalid-cursor' }
  | NotAvailable
> {
  const { ref, cursor, limit } = input;
  const view = [ref.collectionId, ref.edition];
  const afterPath =
    cursor === undefined ? undefined : decodePathCursor(view, cursor);
  if (cursor !== undefined && afterPath === undefined) {
    return { kind: 'invalid-cursor' };
  }
  const page = await listDocuments(db, actor, {
    ref,
    ...(afterPath === undefined ? {} : { afterPath }),
    ...(limit === undefined ? {} : { limit }),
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
export async function previewDocument(
  db: Db,
  actor: Actor,
  input: {
    ref: EditionRef;
    documentId: string;
    versionId?: string | undefined;
    start?: number | undefined;
    end?: number | undefined;
  },
) {
  const { ref, documentId, versionId } = input;
  const read = await readDocument(db, actor, {
    ref,
    documentId,
    ...(versionId === undefined ? {} : { versionId }),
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
