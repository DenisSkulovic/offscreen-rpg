import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { lockedRoot, membership } from '../fixtures/statements.js';
import { requireAdoptableEdition, type Actor } from '../../src/index.js';

const alice: Actor = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const pin = { collectionId: ID, edition: 0 };

/** The statements of one admission; a role of undefined is no membership. */
function admit(...expected: ExpectedStatement[]) {
  const { db } = scriptedDatabase(expected);
  return db.transaction((tx) => requireAdoptableEdition(tx, alice, pin));
}

const root = (mode: string, retiredAt: string | null = null) => ({
  id: ID,
  mode,
  retiredAt,
  managerScopeId: mode === 'managed' ? 'scope' : null,
});

const editionTitle = (rows: Record<string, unknown>[]): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [ID, pin.edition],
  answer: rows,
});

test('DC-63 a member of an active ordinary collection is admitted to an existing exact edition, which becomes searchable', async () => {
  assert.deepEqual(
    await admit(
      lockedRoot(ID, [root('ordinary')]),
      membership(ID, 'alice', 'reader'),
      editionTitle([{ edition: 0, title: 'Story' }]),
      {
        statement: "current_setting('transaction_isolation')",
        answer: [{ level: 'read committed' }],
      },
      { statement: 'select distinct c.id as text_id', values: [ID] },
      {
        statement: 'insert into "collection_indexed_edition"',
        values: [ID, pin.edition, 'eager'],
        answer: [{ edition: pin.edition }],
      },
    ),
    { kind: 'ok', pin, title: 'Story' },
  );
});

test('DC-64 DC-35 DC-9 a missing, managed, retired, private or editionless source is not available and records nothing', async () => {
  const cases: Record<string, ExpectedStatement[]> = {
    missing: [lockedRoot(ID, [])],
    managed: [lockedRoot(ID, [root('managed')])],
    retired: [lockedRoot(ID, [root('ordinary', '2026-12-01T00:00:00Z')])],
    'no membership': [
      lockedRoot(ID, [root('ordinary')]),
      membership(ID, 'alice', undefined),
    ],
    'no such edition': [
      lockedRoot(ID, [root('ordinary')]),
      membership(ID, 'alice', 'owner'),
      editionTitle([]),
    ],
  };
  // A write is none of these statements, so it would be refused.
  for (const [name, expected] of Object.entries(cases)) {
    assert.deepEqual(await admit(...expected), { kind: 'not-available' }, name);
  }
});
