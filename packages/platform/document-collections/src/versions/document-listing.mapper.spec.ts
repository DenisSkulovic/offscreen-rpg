import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDocumentPage, withoutDigests } from './document-listing.mapper.js';

const row = (path: string) => ({
  documentId: path,
  versionId: `v-${path}`,
  path,
  title: path,
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
  digest: `digest-${path}`,
});

test('DC-40 a list page ends at its limit and continues after its last path', () => {
  assert.deepEqual(toDocumentPage([row('a'), row('b'), row('c')], 2), {
    kind: 'ok',
    documents: [row('a'), row('b')],
    nextAfterPath: 'b',
  });
  assert.deepEqual(toDocumentPage([row('a')], 2), {
    kind: 'ok',
    documents: [row('a')],
  });
});

test('DC-47 the listing for members leaves the text digests out and keeps the continuation', () => {
  const { digest: _, ...summary } = row('a');
  assert.deepEqual(
    withoutDigests({
      kind: 'ok',
      documents: [row('a')],
      nextAfterPath: 'a',
    }),
    { kind: 'ok', documents: [summary], nextAfterPath: 'a' },
  );
});
