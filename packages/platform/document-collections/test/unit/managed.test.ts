import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareManagedEdition } from '../../src/managed/managed.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const manager = { scopeId: 'story-1', actorId: 'play' };
const input = (extra: object) => ({
  collectionId: uuid,
  operationId: uuid,
  changes: [],
  ...extra,
});

test('a managed edition requires an exact base; there is no latest fallback', () => {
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

test('an empty change list is an intentional checkpoint', () => {
  const result = prepareManagedEdition(manager, input({ baseEdition: 3 }));
  assert.ok(result.kind === 'ok');
  assert.equal(result.prepared.baseEdition, 3);
  assert.equal(result.prepared.batch.changes.length, 0);
});

test('preparation validates paths, bodies and the manager context', () => {
  const create = (path: string, body: string) => ({
    kind: 'create',
    path,
    title: 'T',
    mediaType: 'text/markdown',
    body,
  });
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: [create('../x', 'b')] }),
    ).kind,
    'invalid-input',
  );
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: [create('a', 'b\0')] }),
    ).kind,
    'invalid-input',
  );
  assert.equal(
    prepareManagedEdition(
      { scopeId: '', actorId: 'p' },
      input({ baseEdition: 0 }),
    ).kind,
    'invalid-input',
  );
  const ok = prepareManagedEdition(
    manager,
    input({ baseEdition: 0, changes: [create('a', 'b')] }),
  );
  assert.ok(ok.kind === 'ok');
  assert.match(ok.prepared.digest, /^[0-9a-f]{64}$/);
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
  assert.notEqual(digest('a', 0), digest('b', 0));
  assert.notEqual(digest('a', 0), digest('a', 1));
  assert.equal(digest('a', 0), digest('a', 0));
});
