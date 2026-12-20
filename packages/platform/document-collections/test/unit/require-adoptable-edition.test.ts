import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { requireAdoptableEdition, type Actor } from '../../src/index.js';

const alice: Actor = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const pin = { collectionId: ID, edition: 0 };

/**
 * A scripted database for one admission. Selects answer in order: the locked root, the actor's
 * grant, the edition. Writes are recorded; the isolation probe answers READ COMMITTED and no
 * text is left to index.
 */
function fakeTx(selects: Record<string, unknown>[][]) {
  const queue = [...selects];
  const { db, statements } = scriptedDatabase((statement) => {
    const text = statement.text.trim();
    if (/^(begin|commit|rollback)\b/i.test(text)) {
      return [];
    }
    if (text.includes('transaction_isolation')) {
      return [{ level: 'read committed' }];
    }
    if (text.includes('select distinct c.id as text_id')) {
      return [];
    }
    if (/^insert\b/i.test(text)) {
      return [{ edition: pin.edition }];
    }
    return /^select\b/i.test(text) ? (queue.shift() ?? []) : [];
  });
  return {
    admit: () =>
      db.transaction((tx) => requireAdoptableEdition(tx, alice, pin)),
    writes: () =>
      statements
        .filter((statement) => /^\s*insert\b/i.test(statement.text))
        .map(() => 'insert'),
  };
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
    [{ edition: 0, title: 'Story' }],
  ]);
  assert.deepEqual(await fake.admit(), {
    kind: 'ok',
    pin,
    title: 'Story',
  });
});

test('DC-64 DC-35 DC-9 a missing, managed, retired, private or editionless source is not available and records nothing', async () => {
  const cases: Record<string, Record<string, unknown>[][]> = {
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
    assert.deepEqual(await fake.admit(), { kind: 'not-available' }, name);
    assert.deepEqual(fake.writes(), [], name);
  }
});
