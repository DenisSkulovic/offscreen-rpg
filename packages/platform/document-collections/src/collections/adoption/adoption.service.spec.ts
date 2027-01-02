import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import {
  ERASED_SOURCE,
  givingBack,
  indexedTexts,
  isolation,
  KEPT_SOURCE,
  lockedRoot,
  membership,
} from '../../../test/fixtures/statements.js';
import { makeServerError } from '../../../test/fixtures/server-error.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { AdoptionRepository } from './adoption.repository.js';
import { AdoptionService } from './adoption.service.js';

const MiB = 1024 * 1024;
const ADOPTER = '00000000-0000-4000-8000-00000000000a';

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

/** The record of who adopted edition 3. */
function recordedFor(adopter: string): ExpectedStatement {
  return {
    statement: 'insert into "collection_adoption"',
    values: [ID, 3, adopter],
  };
}

/** What an admission reads before it pins: the locked source, the member and the edition. */
function admission(role = 'reader'): ExpectedStatement[] {
  return [
    sourceRoot(),
    membership(ID, 'alice', role),
    editionRead([{ edition: 3, title: 'Notes' }], 3),
    recordedFor(ADOPTER),
    isolation('read committed'),
  ];
}

/** `refusal` is what the erasure of an erased collection meets, if anything. */
function setup(statements: readonly ExpectedStatement[], refusal?: Error) {
  const texts = makeTextService();
  const erased: string[] = [];
  const adoptionService = new AdoptionService(
    new CollectionLockRepository(),
    new EditionRepository(),
    new AdoptionRepository(),
    texts,
    {
      eraseUnadopted(_tx, collectionId) {
        erased.push(collectionId);
        return refusal ? Promise.reject(refusal) : Promise.resolve();
      },
    },
  );
  const database = scriptedDatabase(statements);
  return {
    adoptionService,
    erased,
    statements: database.statements,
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
      adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
    );

    expect(admitted).toStrictEqual({ kind: 'ok', pin, title: 'Notes' });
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
    recordedFor(ADOPTER),
    isolation('read committed'),
    unindexedOf([]),
    pinned('eager'),
  ]);

  const adopted = await run((tx) =>
    adoptionService.adoptCurrentEdition(tx, alice, ADOPTER, ID),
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
      adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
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

  await run((tx) =>
    adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
  );

  expect(
    queries().filter(({ text }) => /insert into/i.test(text)),
  ).toHaveLength(4);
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
      adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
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
      adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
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
    adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
  );

  expect(admitted.kind).toBe('ok');
});

test('DC-79 an admission in a transaction that is not read committed fails and records nothing', async () => {
  const { adoptionService, run } = setup([
    ...admission().slice(0, 3),
    isolation('repeatable read'),
  ]);

  const admitting = run((tx) =>
    adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
  );

  await expect(admitting).rejects.toThrow(
    'requires a READ COMMITTED transaction, found repeatable read',
  );
});

// (not built)
test.todo(
  'DC-65 a public reader adopts the current edition; a stale edition conflicts',
);

test('DC-185 an adopter that adopts an edition again is recorded once', async () => {
  const { adoptionService, run, queries } = setup([
    ...admission(),
    unindexedOf([]),
    { statement: 'insert into "collection_indexed_edition"' },
  ]);

  await run((tx) =>
    adoptionService.requireAdoptableEdition(tx, alice, ADOPTER, pin),
  );

  expect(
    queries().find(({ text }) => text.includes('"collection_adoption"'))?.text,
  ).toMatch(/on conflict do nothing$/);
});

test.each([
  { left: [], more: false },
  { left: [{ edition: 3 }], more: true },
])(
  'DC-73 DC-186 DC-188 giving back locks every root in id order before it deletes the listed records, erases what is marked, and answers more $more',
  async ({ left, more }) => {
    const { adoptionService, erased, run, queries } = setup(
      givingBack(ADOPTER, left),
    );

    const given = await run((tx) =>
      adoptionService.giveBackAdoptions(tx, ADOPTER),
    );

    expect(given).toStrictEqual({ kind: 'given_back', more });
    expect(erased).toStrictEqual([ERASED_SOURCE]);
    const ran = queries();
    const locks = ran.filter(({ text }) => text.endsWith('for update'));
    expect(locks.map(({ values }) => values)).toStrictEqual([
      [ERASED_SOURCE],
      [KEPT_SOURCE],
    ]);
    expect(
      ran.findIndex(({ text }) => text.includes('DELETE FROM')),
    ).toBeGreaterThan(ran.findLastIndex((one) => locks.includes(one)));
  },
);

test('DC-189 a delete that another package refuses is taken back to where the giving back began', async () => {
  const refusal = Object.assign(makeServerError('violates', '23001'), {
    table: 'consumer_reference',
  });
  const { adoptionService, run, statements } = setup(
    // The question whether more remain is never reached.
    givingBack(ADOPTER).slice(0, -1),
    refusal,
  );

  const given = await run((tx) =>
    adoptionService.giveBackAdoptions(tx, ADOPTER),
  );

  expect(given).toStrictEqual({ kind: 'in_use' });
  expect(statements.map(({ text }) => text).join(' | ')).toMatch(
    /rollback to savepoint/,
  );
});

test('DC-190 giving back in a transaction that is not read committed fails and reads no record', async () => {
  const { adoptionService, run } = setup([isolation('repeatable read')]);

  const giving = run((tx) => adoptionService.giveBackAdoptions(tx, ADOPTER));

  await expect(giving).rejects.toThrow(
    'requires a READ COMMITTED transaction, found repeatable read',
  );
});
