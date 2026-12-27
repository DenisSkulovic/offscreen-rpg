// Specification: what is asked of the classes of a Library's documents and what its rows are read
// as (SP-96, SP-303, SP-330). The SQL is proved in the publication and reading integration files.
import { expect, test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { DocumentClassRepository } from './document-class.repository.js';

const LIBRARY = '00000000-0000-4000-8000-000000000004';

function setup(script: ExpectedStatement[] = []) {
  const { db, queries } = scriptedDatabase(script);
  return { db, queries, records: new DocumentClassRepository() };
}

test.each([
  { answer: [{ n: 3 }], held: 3 },
  { answer: [], held: 0 },
])(
  'SP-330 the spoiler-sensitive documents a Library has had are counted, $held held',
  async ({ answer, held }) => {
    const { db, records } = setup([
      {
        statement: 'from "story_document_class" where',
        values: [LIBRARY, 'spoiler_sensitive'],
        answer,
      },
    ]);

    const counted = await db.transaction((tx) =>
      records.countSpoilers(tx, LIBRARY),
    );

    expect(counted).toBe(held);
  },
);

test('SP-96 of the documents asked about, those classed ordinary are named', async () => {
  const { db, records } = setup([
    {
      statement: 'from "story_document_class" where',
      values: [LIBRARY, 'ordinary', 'bell', 'plan'],
      answer: [{ id: 'bell' }],
    },
  ]);

  const ordinary = await db.transaction((tx) =>
    records.listOrdinary(tx, LIBRARY, ['bell', 'plan']),
  );

  expect(ordinary).toStrictEqual(new Set(['bell']));
});

test('SP-96 no document asked about is ordinary, and nothing is read for it', async () => {
  const { db, records, queries } = setup();

  const ordinary = await db.transaction((tx) =>
    records.listOrdinary(tx, LIBRARY, []),
  );

  expect(ordinary).toStrictEqual(new Set());
  expect(queries()).toStrictEqual([]);
});

test('SP-96 SP-303 every spoiler-sensitive document the Library has had is named', async () => {
  const { db, records } = setup([
    {
      statement: 'from "story_document_class" where',
      values: [LIBRARY, 'spoiler_sensitive'],
      answer: [{ id: 'plan' }, { id: 'removed' }],
    },
  ]);

  const spoilers = await db.transaction((tx) =>
    records.listSpoilers(tx, LIBRARY),
  );

  expect(spoilers).toStrictEqual(['plan', 'removed']);
});
