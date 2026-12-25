import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import {
  indexedTexts,
  isolation,
  lockedRoot,
  membership,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { AdoptionRepository } from './adoption.repository.js';
import { AdoptionService } from './adoption.service.js';

const MiB = 1024 * 1024;
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };
const pin = { collectionId: ID, edition: 3 };

interface UnindexedRow extends Record<string, unknown> {
  readonly text_id: string;
  readonly byte_length: number;
}

function makeUnindexed(count: number, bytes: number): UnindexedRow[] {
  return Array.from({ length: count }, (_, i) => ({
    text_id: `t${String(i)}`,
    byte_length: bytes,
  }));
}

function sourceRoot(changes: object = {}): ExpectedStatement {
  return lockedRoot(ID, [
    {
      id: ID,
      mode: 'ordinary',
      retiredAt: null,
      managerScopeId: null,
      ...changes,
    },
  ]);
}

function editionRead(
  rows: readonly Record<string, unknown>[],
  ...values: readonly unknown[]
): ExpectedStatement {
  return {
    statement: 'from "collection_edition"',
    values: [ID, ...values],
    answer: rows,
  };
}

function unindexedOf(rows: readonly UnindexedRow[]): ExpectedStatement {
  return {
    statement: 'SELECT DISTINCT stored_text.id AS text_id',
    values: [ID, 3],
    answer: rows,
  };
}

/** The write of the pin; `recorded` is false when another call wrote it before. */
function pinned(mode: string, recorded = true): ExpectedStatement {
  return {
    statement: 'insert into "collection_indexed_edition"',
    values: [ID, 3, mode],
    answer: recorded ? [{ edition: 3 }] : [],
  };
}

function presentIn(rows: readonly UnindexedRow[]): ExpectedStatement {
  return {
    statement: 'SELECT text_id FROM collection_search_text',
    values: [ID],
    answer: rows,
  };
}

/** What an admission reads before it pins: the locked source, the member and the edition. */
function admission(role = 'reader'): ExpectedStatement[] {
  return [
    sourceRoot(),
    membership(ID, 'alice', role),
    editionRead([{ edition: 3, title: 'Lore' }], 3),
    isolation('read committed'),
  ];
}

function setup(statements: readonly ExpectedStatement[]) {
  const texts = makeTextService();
  const adoptionService = new AdoptionService(
    new CollectionLockRepository(),
    new EditionRepository(),
    new AdoptionRepository(),
    texts,
  );
  const database = scriptedDatabase(statements);
  return {
    adoptionService,
    queries: database.queries,
    run: <T>(work: (tx: Tx) => Promise<T>) => database.db.transaction(work),
  };
}

test.each([{ role: 'owner' }, { role: 'editor' }, { role: 'reader' }])(
  'DC-63 DC-121 a member with the role $role is admitted to the exact edition, and its pin is recorded',
  async ({ role }) => {
    const { adoptionService, run } = setup([
      ...admission(role),
      unindexedOf([]),
      pinned('eager'),
    ]);

    const admitted = await run((tx) =>
      adoptionService.requireAdoptableEdition(tx, alice, pin),
    );

    expect(admitted).toStrictEqual({ kind: 'ok', pin, title: 'Lore' });
  },
);

test('DC-101 DC-148 the current edition is read after the source is locked, and is the one pinned', async () => {
  const { adoptionService, run, queries } = setup([
    sourceRoot(),
    membership(ID, 'alice', 'owner'),
    {
      statement: /from "collection_edition" .*order by .*"edition" desc limit/,
      values: [ID, 1],
      answer: [{ edition: 3, title: 'Head' }],
    },
    isolation('read committed'),
    unindexedOf([]),
    pinned('eager'),
  ]);

  const adopted = await run((tx) =>
    adoptionService.adoptCurrentEdition(tx, alice, ID),
  );

  expect(adopted).toStrictEqual({ kind: 'ok', pin, title: 'Head' });
  expect(queries()[0]?.text).toMatch(/for update$/);
});

test.each([
  { name: 'missing', statements: [lockedRoot(ID, [])] },
  { name: 'managed', statements: [sourceRoot({ mode: 'managed' })] },
  { name: 'retired', statements: [sourceRoot({ retiredAt: 'then' })] },
  {
    name: 'private to others',
    statements: [sourceRoot(), membership(ID, 'alice', undefined)],
  },
  {
    name: 'without that edition',
    statements: [
      sourceRoot(),
      membership(ID, 'alice', 'owner'),
      editionRead([], 3),
    ],
  },
])(
  'DC-9 DC-35 DC-64 DC-104 DC-143 a source that is $name is not available, and nothing is recorded',
  async ({ statements }) => {
    const { adoptionService, run } = setup(statements);

    const refused = await run((tx) =>
      adoptionService.requireAdoptableEdition(tx, alice, pin),
    );

    expect(refused).toStrictEqual({ kind: 'not_available' });
  },
);

test('DC-52 DC-121 an edition within the ranking bounds is pinned eager and its missing texts are indexed', async () => {
  const rows = [{ text_id: 't1', byte_length: 5 }];
  const { adoptionService, run, queries } = setup([
    ...admission(),
    unindexedOf(rows),
    pinned('eager'),
    presentIn([]),
    indexedTexts(
      ID,
      ['t1'],
      [{ text_id: 't1', text: 'words', digest: calculateDigest('words') }],
    ),
    {
      statement: 'INSERT INTO collection_search_text',
      values: [ID, 't1', 'words'],
    },
    {
      statement: 'INSERT INTO collection_search_chunk',
      values: [ID, 't1', 'words'],
    },
  ]);

  await run((tx) => adoptionService.requireAdoptableEdition(tx, alice, pin));

  expect(
    queries().filter(({ text }) => /insert into/i.test(text)),
  ).toHaveLength(3);
});

test.each([
  { name: '64 MiB', rows: makeUnindexed(8, 8 * MiB) },
  { name: '500 bodies', rows: makeUnindexed(500, 1) },
])(
  'DC-89 DC-121 an edition with $name left to index is still indexed',
  async ({ rows }) => {
    const { adoptionService, run } = setup([
      ...admission(),
      unindexedOf(rows),
      pinned('eager'),
      presentIn(rows),
    ]);

    const admitted = await run((tx) =>
      adoptionService.requireAdoptableEdition(tx, alice, pin),
    );

    expect(admitted.kind).toBe('ok');
  },
);

test.each([
  { name: 'over 64 MiB', rows: makeUnindexed(9, 8 * MiB) },
  { name: '501 bodies', rows: makeUnindexed(501, 1) },
])(
  'DC-52 DC-89 DC-121 an edition with $name left to index is pinned on demand, and nothing is indexed',
  async ({ rows }) => {
    const { adoptionService, run } = setup([
      ...admission(),
      unindexedOf(rows),
      pinned('on-demand'),
    ]);

    const admitted = await run((tx) =>
      adoptionService.requireAdoptableEdition(tx, alice, pin),
    );

    expect(admitted.kind).toBe('ok');
  },
);

test('DC-121 an edition that another call has pinned already is not indexed again', async () => {
  const { adoptionService, run } = setup([
    ...admission(),
    unindexedOf(makeUnindexed(1, 5)),
    pinned('eager', false),
  ]);

  const admitted = await run((tx) =>
    adoptionService.requireAdoptableEdition(tx, alice, pin),
  );

  expect(admitted.kind).toBe('ok');
});

test('DC-79 an admission in a transaction that is not read committed fails and records nothing', async () => {
  const { adoptionService, run } = setup([
    ...admission().slice(0, 3),
    isolation('repeatable read'),
  ]);

  const admitting = run((tx) =>
    adoptionService.requireAdoptableEdition(tx, alice, pin),
  );

  await expect(admitting).rejects.toThrow(
    'requires a READ COMMITTED transaction, found repeatable read',
  );
});

// (not built)
test.todo(
  'DC-65 a public reader adopts the current edition; a stale edition conflicts',
);
