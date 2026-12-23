import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareManagedEdition } from './managed-preparation.rules.js';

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
  for (const extra of [{}, { baseEdition: -1 }, { baseEdition: 1.5 }]) {
    assert.deepEqual(prepareManagedEdition(manager, input(extra)), {
      kind: 'invalid-input',
      issues: ['baseEdition: an exact base edition is required'],
    });
  }
});

test('DC-33 an empty candidate against an exact base is valid (an intentional checkpoint)', () => {
  const result = prepareManagedEdition(manager, input({ baseEdition: 3 }));
  assert.ok(result.kind === 'ok');
  assert.equal(result.prepared.baseEdition, 3);
  assert.equal(result.prepared.scopeId, 'story-1');
  assert.equal(result.prepared.actorId, 'play');
  assert.equal(result.prepared.batch.baseEdition, 3);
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
  const refused = prepareManagedEdition(
    { scopeId: '', actorId: 'p' },
    input({ baseEdition: 0 }),
  );
  assert.ok(refused.kind === 'invalid-input');
  assert.match(refused.issues[0] ?? '', /^manager\.scopeId: /);
  assert.equal(
    prepareManagedEdition(
      manager,
      input({ baseEdition: 0, changes: [create('a')] }),
    ).kind,
    'ok',
  );
});

test('DC-85 a managed candidate holds at most 256 changes and 8 MiB of bodies', () => {
  const kindOf = (changes: unknown[]) =>
    prepareManagedEdition(manager, input({ baseEdition: 0, changes })).kind;
  const creates = (n: number) =>
    Array.from({ length: n }, (_, i) => create(`f${String(i)}`));
  assert.equal(kindOf(creates(256)), 'ok');
  assert.equal(kindOf(creates(257)), 'invalid-input');
  const half = 'a'.repeat(4 * 1024 * 1024);
  assert.equal(
    kindOf([create('a', half), create('b', `${half}a`)]),
    'invalid-input',
  );
});

test('DC-30 the digest binds the scope, the actor, the base edition and the changes', () => {
  const digest = (
    scopeId: string,
    baseEdition: number,
    actorId = 'play',
    changes: unknown[] = [],
  ) => {
    const result = prepareManagedEdition(
      { scopeId, actorId },
      input({ baseEdition, changes }),
    );
    assert.ok(result.kind === 'ok');
    return result.prepared.digest;
  };
  assert.match(digest('a', 0), /^[0-9a-f]{64}$/);
  assert.notEqual(digest('a', 0), digest('b', 0));
  assert.notEqual(digest('a', 0), digest('a', 1));
  assert.notEqual(digest('a', 0), digest('a', 0, 'other'));
  assert.notEqual(digest('a', 0), digest('a', 0, 'play', [create('x')]));
  assert.equal(digest('a', 0), digest('a', 0));
});
