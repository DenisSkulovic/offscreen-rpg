import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { calculateDigest } from '@offscreen/text-versioning';
import { lockedRoot, membership } from '../../../test/fixtures/statements.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { AdoptionRepository } from './adoption.repository.js';
import { AdoptionService } from './adoption.service.js';

const adoption = new AdoptionService(
  new CollectionLockRepository(),
  new EditionRepository(),
  new AdoptionRepository(),
  new DocumentTextService(
    new SearchTextRepository(),
    new DocumentVersionRepository(),
    createTextStore(),
  ),
);

const alice = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const pin = { collectionId: ID, edition: 0 };

const root = (mode: string, retiredAt: string | null = null) => ({
  id: ID,
  mode,
  retiredAt,
  managerScopeId: mode === 'managed' ? 'scope' : null,
});
const editionTitle = (
  rows: Record<string, unknown>[],
  ...values: unknown[]
): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [ID, ...values],
  answer: rows,
});
const isolation = (level: string): ExpectedStatement => ({
  statement: "current_setting('transaction_isolation')",
  answer: [{ level }],
});
const unindexedOf = (texts: Record<string, unknown>[]): ExpectedStatement => ({
  statement: 'select distinct c.id as text_id',
  values: [ID, pin.edition],
  answer: texts,
});
const pinned = (mode: string, rows: unknown[] = [0]): ExpectedStatement => ({
  statement: 'insert into "collection_indexed_edition"',
  values: [ID, pin.edition, mode],
  answer: rows.map((edition) => ({ edition })),
});
const admittedTo = (role = 'reader') => [
  lockedRoot(ID, [root('ordinary')]),
  membership(ID, 'alice', role),
  editionTitle([{ edition: 0, title: 'Story' }], pin.edition),
  isolation('read committed'),
];

function admit(...expected: ExpectedStatement[]) {
  const fake = scriptedDatabase(expected);
  const result = fake.db.transaction((tx) =>
    adoption.requireAdoptableEdition(tx, alice, pin),
  );
  return { result, fake };
}
const inserted = (fake: ScriptedDatabase) =>
  fake.queries().filter(({ text }) => /^\s*insert into/i.test(text));

test('DC-63 DC-101 a member of any role is admitted to an existing exact edition, its title returned, the pin recorded', async () => {
  for (const role of ['owner', 'editor', 'reader']) {
    const { result, fake } = admit(
      ...admittedTo(role),
      unindexedOf([]),
      pinned('eager'),
    );
    assert.deepEqual(await result, { kind: 'ok', pin, title: 'Story' });
    assert.equal(inserted(fake).length, 1);
  }
});

test('DC-101 the current edition is read after the source root lock and is the one pinned', async () => {
  const fake = scriptedDatabase([
    lockedRoot(ID, [root('ordinary')]),
    membership(ID, 'alice', 'owner'),
    {
      statement: /from "collection_edition" .*order by .*"edition" desc limit/,
      values: [ID, 1],
      answer: [{ edition: 7, title: 'Head' }],
    },
    isolation('read committed'),
    {
      statement: 'select distinct c.id as text_id',
      values: [ID, 7],
    },
    {
      statement: 'insert into "collection_indexed_edition"',
      values: [ID, 7, 'eager'],
      answer: [{ edition: 7 }],
    },
  ]);
  assert.deepEqual(
    await fake.db.transaction((tx) =>
      adoption.adoptCurrentEdition(tx, alice, ID),
    ),
    { kind: 'ok', pin: { collectionId: ID, edition: 7 }, title: 'Head' },
  );
  assert.match(fake.queries()[0]?.text ?? '', /for update$/);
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
      editionTitle([], pin.edition),
    ],
  };
  // A write is none of these statements, so it would be refused.
  for (const [name, expected] of Object.entries(cases)) {
    assert.deepEqual(
      await admit(...expected).result,
      { kind: 'not-available' },
      name,
    );
  }
});

test('DC-52 DC-89 an edition with over 64 MiB or 500 bodies left to index is pinned on demand and nothing is indexed', async () => {
  const mib = 1024 * 1024;
  const texts = (count: number, bytes: number) =>
    Array.from({ length: count }, (_, i) => ({
      text_id: `t${String(i)}`,
      byte_length: bytes,
    }));
  for (const within of [texts(8, 8 * mib), texts(500, 1)]) {
    const { result } = admit(
      ...admittedTo(),
      unindexedOf(within),
      pinned('eager'),
      {
        statement: 'select text_id from collection_search_text',
        // Already there, so nothing is read or written.
        answer: within,
      },
    );
    assert.equal((await result).kind, 'ok');
  }
  for (const over of [[...texts(8, 8 * mib), ...texts(1, 1)], texts(501, 1)]) {
    const { result } = admit(
      ...admittedTo(),
      unindexedOf(over),
      pinned('on-demand'),
    );
    assert.equal((await result).kind, 'ok');
  }
});

test('DC-52 an eager pin recorded by this call indexes the missing texts', async () => {
  const text = { text_id: 't1', byte_length: 5 };
  const { result, fake } = admit(
    ...admittedTo(),
    unindexedOf([text]),
    pinned('eager'),
    { statement: 'select text_id from collection_search_text', values: [ID] },
    {
      statement: 'from collection_search_text s',
      values: [ID, ['t1']],
      answer: [
        { text_id: 't1', text: 'words', digest: calculateDigest('words') },
      ],
    },
    { statement: 'insert into collection_search_text', values: ['words'] },
    { statement: 'insert into collection_search_chunk', values: [ID] },
  );
  assert.equal((await result).kind, 'ok');
  assert.equal(inserted(fake).length, 3);
});

test('DC-30 an eager pin that another call already recorded indexes nothing', async () => {
  const { result } = admit(
    ...admittedTo(),
    unindexedOf([{ text_id: 't1', byte_length: 5 }]),
    pinned('eager', []),
  );
  assert.equal((await result).kind, 'ok');
});

test('DC-79 an admission outside READ COMMITTED fails and records nothing', async () => {
  for (const answer of [[{ level: 'repeatable read' }], []]) {
    const { result } = admit(...admittedTo().slice(0, 3), {
      statement: "current_setting('transaction_isolation')",
      answer,
    });
    await assert.rejects(result, /READ COMMITTED/);
  }
});

// (not built)
test.todo(
  'DC-65 a public reader adopts the current edition; a stale edition conflicts',
);
