import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { CATALOGUE, catalogueRead } from '../../test/fixtures/catalogue.js';
import { CatalogueRepository } from './catalogue.repository.js';
import { CatalogueService } from './catalogue.service.js';

const alice = { userId: 'alice' };

function setup(statements: readonly ExpectedStatement[] = []) {
  const catalogueService = new CatalogueService(new CatalogueRepository());
  return { catalogueService, ...scriptedDatabase(statements) };
}

test('DC-48 a page holds the limit and says how to go on', async () => {
  const { catalogueService, db } = setup([
    catalogueRead(CATALOGUE, 'alice', 'owner', 3),
  ]);

  const page = await catalogueService.listCollections(db, alice, {
    scope: 'mine',
    limit: 2,
  });

  expect.assert(page.kind === 'ok');
  expect(page.items).toStrictEqual(CATALOGUE.slice(0, 2));
  expect(page.nextCursor).toBeTypeOf('string');
});

test('DC-48 the last page names no next one', async () => {
  const { catalogueService, db } = setup([
    catalogueRead(CATALOGUE, 'alice', 'owner', 4),
  ]);

  const page = await catalogueService.listCollections(db, alice, {
    scope: 'mine',
    limit: 3,
  });

  expect(page).toStrictEqual({ kind: 'ok', items: CATALOGUE });
});

test('DC-48 the catalogue asks for active ordinary collections, by title then id', async () => {
  const { catalogueService, db, queries } = setup([
    catalogueRead([], 'alice', 'owner', 'ordinary', 51),
  ]);

  await catalogueService.listCollections(db, alice, { scope: 'mine' });

  const text = queries()[0]?.text;
  expect(text).toContain('"retired_at" is null');
  expect(text).toContain('order by "collection_edition"."edition" desc limit');
  expect(text).toContain(
    'order by "head"."title" asc, "collection_grant"."collection_id" asc',
  );
});

test('DC-151 a catalogue page holds at most 100 items', async () => {
  const many = Array.from({ length: 150 }, (_, i) => ({
    collectionId: 'c',
    edition: 0,
    title: `t${String(i)}`,
  }));
  const { catalogueService, db } = setup([
    catalogueRead(many, 'alice', 'editor', 'reader', 101),
  ]);

  const page = await catalogueService.listCollections(db, alice, {
    scope: 'shared',
    limit: 1000,
  });

  expect.assert(page.kind === 'ok');
  expect(page.items).toHaveLength(100);
});

test('DC-48 the next page starts after the last title and id, under the same escaped filter', async () => {
  const mine = { scope: 'mine', q: '50%' } as const;
  const { catalogueService, db } = setup([
    catalogueRead(CATALOGUE, 'alice', 'owner', '%50\\%%', 2),
    catalogueRead(
      [],
      'alice',
      'owner',
      '%50\\%%',
      'Alpha',
      CATALOGUE[0]?.collectionId,
      51,
    ),
  ]);
  const first = await catalogueService.listCollections(db, alice, {
    ...mine,
    limit: 1,
  });
  expect.assert(first.kind === 'ok' && first.nextCursor !== undefined);

  const next = await catalogueService.listCollections(db, alice, {
    ...mine,
    cursor: first.nextCursor,
  });

  expect(next).toStrictEqual({ kind: 'ok', items: [] });
});

test.each([
  { fault: 'a cursor that is none', options: { scope: 'mine', cursor: '!' } },
  { fault: 'an empty cursor', options: { scope: 'mine', cursor: '' } },
] as const)('DC-48 $fault is refused before any read', async ({ options }) => {
  const { catalogueService, db, statements } = setup();

  const page = await catalogueService.listCollections(db, alice, options);

  expect(page).toStrictEqual({ kind: 'invalid_cursor' });
  expect(statements).toStrictEqual([]);
});

test('DC-48 a filter that is too long is refused before any read', async () => {
  const { catalogueService, db, statements } = setup();

  const page = await catalogueService.listCollections(db, alice, {
    scope: 'mine',
    q: 'a'.repeat(201),
  });

  expect(page).toStrictEqual({ kind: 'invalid_query', reason: 'too_long' });
  expect(statements).toStrictEqual([]);
});

test('DC-49 the public scope is refused before any read', async () => {
  const { catalogueService, db, statements } = setup();

  const page = await catalogueService.listCollections(db, alice, {
    scope: 'public',
  });

  expect(page).toStrictEqual({ kind: 'not_available' });
  expect(statements).toStrictEqual([]);
});

test.todo('DC-49 the catalogue lists active public collections for discovery');
