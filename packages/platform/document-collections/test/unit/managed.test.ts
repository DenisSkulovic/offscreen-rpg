import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_BATCH_BYTES,
  MAX_BATCH_CHANGES,
  prepareManagedEdition,
} from '../../src/index.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const manager = { scopeId: 'story-1', actorId: 'play' };
const input = (extra: object) => ({
  collectionId: uuid,
  operationId: uuid,
  changes: [],
  ...extra,
});
const create = (path: string, body = 'b') => ({
  kind: 'create',
  path,
  title: 'T',
  mediaType: 'text/markdown',
  body,
});

test('DC-33 a managed candidate requires an exact base; there is no latest fallback', () => {
  assert.equal(prepareManagedEdition(manager, input({})).kind, 'invalid-input');
  assert.equal(
    prepareManagedEdition(manager, input({ baseEdition: -1 })).kind,
    'invalid-input',
  );
  assert.equal(
    prepareManagedEdition(manager, input({ baseEdition: 1.5 })).kind,
    'invalid-input',
  );
});

test('DC-33 an empty candidate against an exact base is valid (an intentional checkpoint)', () => {
  const result = prepareManagedEdition(manager, input({ baseEdition: 3 }));
  assert.ok(result.kind === 'ok');
  assert.equal(result.prepared.baseEdition, 3);
  assert.equal(result.prepared.batch.changes.length, 0);
});

test('DC-33 DC-17 DC-19 an invalid path, an ill-formed body or an empty manager scope is invalid-input', () => {
  for (const changes of [[create('../x')], [create('a', 'b\ud800')]]) {
    assert.equal(
      prepareManagedEdition(manager, input({ baseEdition: 0, changes })).kind,
      'invalid-input',
      JSON.stringify(changes),
    );
  }
  assert.equal(
    prepareManagedEdition(
      { scopeId: '', actorId: 'p' },
      input({ baseEdition: 0 }),
    ).kind,
    'invalid-input',
  );
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: [create('a')] }),
    ).kind,
    'ok',
  );
});

test('DC-85 a managed candidate holds at most 256 changes and 8 MiB of bodies', () => {
  const creates = (n: number) =>
    Array.from({ length: n }, (_, i) => create(`f${String(i)}`));
  assert.equal(MAX_BATCH_CHANGES, 256);
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: creates(256) }),
    ).kind,
    'ok',
  );
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: creates(257) }),
    ).kind,
    'invalid-input',
  );
  const half = 'a'.repeat(MAX_BATCH_BYTES / 2);
  assert.equal(
    prepareManagedEdition(
      manager,
      input({
        baseEdition: 0,
        changes: [create('a', half), create('b', `${half}a`)],
      }),
    ).kind,
    'invalid-input',
  );
});

test('the digest binds the scope and the base edition', () => {
  const digest = (scopeId: string, baseEdition: number) => {
    const result = prepareManagedEdition(
      { scopeId, actorId: 'play' },
      input({ baseEdition }),
    );
    assert.ok(result.kind === 'ok');
    return result.prepared.digest;
  };
  assert.match(digest('a', 0), /^[0-9a-f]{64}$/);
  assert.notEqual(digest('a', 0), digest('b', 0));
  assert.notEqual(digest('a', 0), digest('a', 1));
  assert.equal(digest('a', 0), digest('a', 0));
});
