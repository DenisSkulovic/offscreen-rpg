import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  contentHits,
  metadataHits,
  onDemandHits,
} from './search-hits.mapper.js';

const ids = { document_id: 'd', version_id: 'v', path: 'p' };
const hit = { documentId: 'd', versionId: 'v', path: 'p' };

test('DC-45 DC-50 a content hit carries its ids, score and document-relative line, and keeps the printed score in its key', () => {
  const found = contentHits(
    [
      {
        ...ids,
        score: '0.0607927',
        chunk_text: 'a dragon',
        lines_before: '4',
        verified: true,
      },
      {
        ...ids,
        score: '1',
        chunk_text: null,
        lines_before: null,
        verified: true,
      },
    ],
    'dragon',
  );
  assert.deepEqual(found.items, [
    { ...hit, line: 5, score: 0.0607927 },
    { ...hit, line: null, score: 1 },
  ]);
  assert.deepEqual(found.keys[0], {
    score: '0.0607927',
    path: 'p',
    documentId: 'd',
  });
  assert.equal(found.incomplete, false);
});

test('DC-45 DC-51 a metadata hit has no line or score', () => {
  assert.deepEqual(metadataHits([ids]), {
    items: [{ ...hit, line: null }],
    keys: [{ path: 'p', documentId: 'd' }],
    incomplete: false,
  });
});

test('DC-45 DC-52 an on-demand hit takes its ids from the version and its score from the ranking', () => {
  const row = { ...ids, text_id: 't', byte_length: 1, byteLength: 1 };
  assert.deepEqual(
    onDemandHits([{ hit: { id: 'd', score: 0.5, line: 3 }, row }]),
    {
      items: [{ ...hit, line: 3, score: 0.5 }],
      keys: [{ score: '0.5', path: 'p', documentId: 'd' }],
    },
  );
});
