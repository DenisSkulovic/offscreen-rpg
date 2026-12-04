// DOC-D01-01 T04 (isolation): separate object-storage scopes never share physical bytes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TextVersioning } from '../../dist/index.js';
import { DOC, createMemoryOrigin, keyOf, largeBody, record, rejectsWith } from '../fixtures/memory-origin.mjs';

test('identical logical bytes in two scopes grant no access: an empty store reads missing and the other store sees nothing', async () => {
  const full = createMemoryOrigin();
  const empty = createMemoryOrigin();
  const owner = new TextVersioning(full.store);
  const g1 = record(DOC, 1, null, largeBody(0));
  assert.deepEqual(await owner.create(DOC, largeBody(0)), g1.ref);
  full.resetTrace();

  const stranger = new TextVersioning(empty.store);
  await rejectsWith(stranger.read(g1.ref), 'missing');
  assert.deepEqual(full.trace, [], 'the other scope saw zero operations');
  assert.ok(empty.trace.length > 0 && empty.trace.every((t) => t.op === 'get'));
  assert.deepEqual(empty.ops(), [`get ${keyOf(g1.ref)}`]);
  assert.equal(empty.map.size, 0, 'reading wrote nothing');
});

test('the same text ID in two scopes evolves independently and a revise never reaches the other store', async () => {
  const a = createMemoryOrigin();
  const b = createMemoryOrigin();
  const svcA = new TextVersioning(a.store);
  const svcB = new TextVersioning(b.store);
  const a1 = await svcA.create(DOC, 'scope A');
  const b1 = await svcB.create(DOC, 'scope B');
  assert.notEqual(a1.revisionId, b1.revisionId, 'different text in the same namespace shape');
  b.resetTrace();
  const a2 = await svcA.revise(a1, 'scope A, second');
  assert.deepEqual(b.trace, [], 'scope B untouched');
  await rejectsWith(svcB.read(a2), 'missing');
  // B has a different genesis at the same key: A's ref never verifies there (hash mismatch), nothing leaks.
  await rejectsWith(svcB.read(a1), 'corrupt');
  assert.equal((await svcB.read(b1)).text, 'scope B');
  assert.deepEqual([...b.map.keys()], [keyOf(b1)]);
});
