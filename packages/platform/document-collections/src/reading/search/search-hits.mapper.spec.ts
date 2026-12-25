import { expect, test } from 'vitest';
import {
  contentHits,
  metadataHits,
  onDemandHits,
} from './search-hits.mapper.js';

const ids = { document_id: 'd', version_id: 'v', path: 'p' };
const hit = { documentId: 'd', versionId: 'v', path: 'p' };

test('DC-45 DC-50 DC-114 DC-157 a content hit carries its ids, its score, its line in the document and its excerpt', () => {
  const row = {
    ...ids,
    score: '0.0607927',
    chunk_text: 'a dragon',
    lines_before: 4,
    verified: true,
  };

  const found = contentHits([row], 'dragon');

  expect(found).toStrictEqual({
    items: [{ ...hit, line: 5, excerpt: 'a dragon', score: 0.0607927 }],
    keys: [{ score: '0.0607927', path: 'p', documentId: 'd' }],
    incomplete: false,
  });
});

test('DC-114 a content hit whose chunk does not show the term has no line', () => {
  const row = {
    ...ids,
    score: '1',
    chunk_text: null,
    lines_before: null,
    verified: true,
  };

  const found = contentHits([row], 'dragon');

  expect(found.items).toStrictEqual([
    { ...hit, line: null, excerpt: '', score: 1 },
  ]);
});

test('DC-45 DC-51 a metadata hit has neither line, excerpt nor score', () => {
  expect(metadataHits([ids])).toStrictEqual({
    items: [{ ...hit, line: null }],
    keys: [{ path: 'p', documentId: 'd' }],
    incomplete: false,
  });
});

test('DC-45 DC-52 DC-114 DC-157 a hit ranked on demand takes its ids from the version and its score, line and excerpt from the ranking', () => {
  const row = { ...ids, text_id: 't', byte_length: 1, byteLength: 1 };

  const found = onDemandHits([
    { hit: { id: 'd', score: 0.5, line: 3, excerpt: 'a dragon' }, row },
  ]);

  expect(found).toStrictEqual({
    items: [{ ...hit, line: 3, excerpt: 'a dragon', score: 0.5 }],
    keys: [{ score: '0.5', path: 'p', documentId: 'd' }],
  });
});
