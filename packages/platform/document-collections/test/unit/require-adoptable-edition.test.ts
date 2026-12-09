import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import { requireAdoptableEdition } from '../../src/adoption/require-adoptable-edition.js';
import { NOT_AVAILABLE, type Actor } from '../../src/operations.js';

const alice: Actor = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const pin = { collectionId: ID, edition: 0 };

function chain<T>(value: T) {
  const link: unknown = new Proxy(() => link, {
    get: (_target, key) => {
      if (key === 'then') {
        return (resolve: (v: unknown) => void) => resolve(value);
      }
      if (key === 'for') {
        return () => Promise.resolve(value);
      }
      return () => link;
    },
  });
  return link;
}

test('a missing or ineligible root refuses before the grant is read', async () => {
  const log: string[] = [];
  const tx = {
    select: () => {
      log.push('select');
      return chain(
        log.length === 1
          ? [{ id: ID, mode: 'managed', retiredAt: null, managerScopeId: 'x' }]
          : [{ role: 'owner' }],
      );
    },
  } as unknown as Tx;
  assert.deepEqual(
    await requireAdoptableEdition(tx, alice, pin),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    log,
    ['select'],
    'grant select must not run after a managed root',
  );
});

test('a missing grant refuses after the root lock without pinning', async () => {
  const log: string[] = [];
  const tx = {
    select: () => {
      log.push('select');
      return chain(
        log.length === 1
          ? [
              {
                id: ID,
                mode: 'ordinary',
                retiredAt: null,
                managerScopeId: null,
              },
            ]
          : log.length === 2
            ? []
            : [{ edition: 0 }],
      );
    },
    insert: () => {
      log.push('insert');
      return chain([]);
    },
    execute: async () => {
      log.push('execute');
      return { rows: [{ level: 'read committed' }] };
    },
  } as unknown as Tx;
  assert.deepEqual(
    await requireAdoptableEdition(tx, alice, pin),
    NOT_AVAILABLE,
  );
  assert.ok(!log.includes('insert'));
  assert.ok(!log.includes('execute'));
});
