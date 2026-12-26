import { expect, test } from 'vitest';
import { toDocumentPage, withoutDigests } from './document-listing.mapper.js';
import type { DocumentSummary, ExactDocument } from './edition.types.js';

function makeSummary(path: string): DocumentSummary {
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

function makeRow(path: string): ExactDocument {
  return { ...makeSummary(path), digest: `digest-${path}` };
}

test('DC-40 a page with a row beyond its limit ends there and continues after its last path', () => {
  const rows = [makeRow('a'), makeRow('b'), makeRow('c')];

  const page = toDocumentPage(rows, 2);

  expect(page).toStrictEqual({
    kind: 'ok',
    documents: [makeRow('a'), makeRow('b')],
    nextAfterPath: 'b',
  });
});

test('DC-40 DC-135 the last page has no continuation, and gives the digest of each text', () => {
  expect(toDocumentPage([makeRow('a')], 2)).toStrictEqual({
    kind: 'ok',
    documents: [makeRow('a')],
  });
});

test('DC-47 DC-164 the listing for members leaves the digests out and keeps the continuation', () => {
  const page = withoutDigests({
    kind: 'ok',
    documents: [makeRow('a')],
    nextAfterPath: 'a',
  });

  expect(page).toStrictEqual({
    kind: 'ok',
    documents: [makeSummary('a')],
    nextAfterPath: 'a',
  });
});
