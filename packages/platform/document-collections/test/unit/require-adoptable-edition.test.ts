import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import { requireAdoptableEdition, type Actor } from '../../src/index.js';

const alice: Actor = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const pin = { collectionId: ID, edition: 0 };

/** A query chain that resolves to `value` whether awaited or ended with `.for(...)`. */
function chain(value: unknown) {
  const link: unknown = new Proxy(() => link, {
    get: (_target, key) => {
      if (key === 'then') {
        return (resolve: (v: unknown) => void) => {
          resolve(value);
        };
      }
      if (key === 'for') {
        return () => Promise.resolve(value);
      }
      return () => link;
    },
  });
  return link;
}

/**
 * A transaction double. Selects answer in order: the locked root, the actor's grant, the
 * edition. Writes are recorded; the isolation probe answers READ COMMITTED and no text is
 * left to index.
 */
function fakeTx(selects: unknown[][]) {
  const writes: string[] = [];
  const queue = [...selects];
  let probes = 0;
  const tx = {
    select: () => chain(queue.shift() ?? []),
    insert: () => {
      writes.push('insert');
      return chain([{ edition: pin.edition }]);
    },
    execute: () => {
      probes += 1;
      return Promise.resolve(
        probes === 1 ? { rows: [{ level: 'read committed' }] } : { rows: [] },
      );
    },
  } as unknown as Tx;
  return { tx, writes };
}

const root = (mode: string, retiredAt: string | null = null) => ({
  id: ID,
  mode,
  retiredAt,
  managerScopeId: mode === 'managed' ? 'scope' : null,
});

test('DC-63 a member of an active ordinary collection is admitted to an existing exact edition', async () => {
  const fake = fakeTx([
    [root('ordinary')],
    [{ role: 'reader' }],
    [{ edition: 0 }],
  ]);
  assert.deepEqual(await requireAdoptableEdition(fake.tx, alice, pin), {
    kind: 'ok',
    pin,
  });
});

test('DC-64 DC-35 DC-9 a missing, managed, retired, private or editionless source is not available and records nothing', async () => {
  const cases: Record<string, unknown[][]> = {
    missing: [[]],
    managed: [[root('managed')], [{ role: 'owner' }], [{ edition: 0 }]],
    retired: [
      [root('ordinary', '2026-12-01T00:00:00Z')],
      [{ role: 'owner' }],
      [{ edition: 0 }],
    ],
    'no membership': [[root('ordinary')], [], [{ edition: 0 }]],
    'no such edition': [[root('ordinary')], [{ role: 'owner' }], []],
  };
  for (const [name, selects] of Object.entries(cases)) {
    const fake = fakeTx(selects);
    assert.deepEqual(
      await requireAdoptableEdition(fake.tx, alice, pin),
      { kind: 'not-available' },
      name,
    );
    assert.deepEqual(fake.writes, [], name);
  }
});
