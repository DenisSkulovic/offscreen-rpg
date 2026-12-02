// DV-E1-04 T02 (DV-A5 isolation): separate object-storage scopes never share physical bytes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DocumentVersioning } from '../../dist/index.js';
import { DOC, createMemoryOrigin, keyOf, largeBody, mdRecord } from '../fixtures/memory-origin.mjs';

test('identical logical bytes in two scopes grant no access: an empty store reads missing and the other store sees nothing', async () => {
  const full = createMemoryOrigin();
  const empty = createMemoryOrigin();
  const owner = new DocumentVersioning(full.store);
  const g1 = mdRecord(DOC, 1, null, largeBody(0));
  assert.deepEqual(await owner.create({ documentId: DOC, content: { kind: 'markdown', body: largeBody(0) } }), g1.ref);
  full.resetTrace();

  const stranger = new DocumentVersioning(empty.store);
  await assert.rejects(stranger.read(g1.ref), (e) => e.code === 'missing');
  assert.deepEqual(full.trace, [], 'the other scope saw zero operations');
  assert.ok(empty.trace.length > 0 && empty.trace.every((t) => t.op === 'get'));
  assert.deepEqual(empty.ops(), [`get ${keyOf(g1.ref)}`]);
  assert.equal(empty.map.size, 0, 'reading wrote nothing');
});