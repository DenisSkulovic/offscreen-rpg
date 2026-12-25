import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import type { DocumentSummary } from '../../src/versions/edition.types.js';
import { editionCheck, indexedTexts, liveDocuments } from './statements.js';

export const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
export const DOCUMENT = '00000000-0000-4000-8000-000000000001';
export const ref = { collectionId: COLLECTION, edition: 2 };

export function makeSummary(path: string): DocumentSummary {
  return {
    documentId: path,
    versionId: `v-${path}`,
    path,
    title: path,
    mediaType: 'text/markdown',
    labels: [],
    utf8Bytes: 1,
  };
}

/** The row of a listed document, with the digest of its text. */
export function makeRow(path: string): Record<string, unknown> {
  return { ...makeSummary(path), digest: calculateDigest(path) };
}

export function makeVersion(fromEdition: number): Record<string, unknown> {
  return {
    documentId: DOCUMENT,
    versionId: `v${String(fromEdition)}`,
    fromEdition,
    toEdition: null,
    path: 'p',
    title: 't',
  };
}

export function historyRows(
  rows: readonly Record<string, unknown>[],
  ...values: readonly unknown[]
): ExpectedStatement {
  return {
    statement: /from "collection_document_version" .*"from_edition" desc/,
    values: [COLLECTION, DOCUMENT, ...values],
    answer: rows,
  };
}

/** The check of the edition and the row of the document `a.md`, whose text is `text-1`. */
export function documentReads(
  ...asked: readonly unknown[]
): ExpectedStatement[] {
  return [
    editionCheck(ref),
    liveDocuments(
      ref,
      [{ ...makeSummary('a.md'), documentId: DOCUMENT, textId: 'text-1' }],
      DOCUMENT,
      ...asked,
    ),
  ];
}

/** The reads of the document `a.md` whose body is `text`. */
export function bodyReads(
  text: string,
  ...asked: readonly unknown[]
): ExpectedStatement[] {
  return [
    ...documentReads(...asked),
    indexedTexts(
      COLLECTION,
      ['text-1'],
      [{ text_id: 'text-1', digest: calculateDigest(text), text }],
    ),
  ];
}

/** The named edition and the one before it exist. */
export const bothEditions: ExpectedStatement = {
  statement: 'from "collection_edition"',
  values: [COLLECTION, 1, 2],
  answer: [{ edition: 1 }, { edition: 2 }],
};

/** The changes of an edition that adds one document and removes another. */
export const changeRows: ExpectedStatement = {
  statement: 'with "ended" as',
  answer: [
    {
      documentId: 'added',
      beforeVersionId: null,
      beforePath: null,
      afterVersionId: 'v2',
      afterPath: 'b',
    },
    {
      documentId: 'removed',
      beforeVersionId: 'v1',
      beforePath: 'a',
      afterVersionId: null,
      afterPath: null,
    },
  ],
};

export function makePairs(
  count: number,
): { documentId: string; versionId: string }[] {
  return Array.from({ length: count }, () => ({
    documentId: 'd',
    versionId: 'v',
  }));
}
