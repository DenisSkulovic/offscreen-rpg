import { afterAll, beforeAll, expect, test } from 'vitest';

import { createTestDatabase } from '../../../packages/foundation/db/dist/src/test-database/index.js';
import { Values } from './values.ts';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let values: Values;

beforeAll(async () => {
  database = await createTestDatabase();
  await database.admin.query(
    `CREATE TABLE public.load_probe (
       owner_id text NOT NULL,
       state text NOT NULL CHECK (state IN ('running', 'published')),
       kind text NOT NULL,
       CHECK (state = 'running' OR kind IN ('a', 'b'))
     );
     INSERT INTO public.load_probe VALUES
       ('few', 'published', 'a'), ('many', 'published', 'a'), ('many', 'published', 'a')`,
  );
  values = await Values.read(database.admin);
});

afterAll(async () => {
  await database.close();
});

test('DEV-83 an id that is not in the data becomes the commonest one', async () => {
  const bound = await values.bind({
    text: 'select * from load_probe where owner_id = $1',
    values: ['nobody'],
  });

  expect(bound).toEqual({ values: ['many'], source: 'load', unproven: false });
});

test('DEV-83 a state that no row is in stays as it was sent, and is named as not from the data', async () => {
  const bound = await values.bind({
    text: 'select * from load_probe where owner_id = $1 and state = $2',
    values: ['nobody', 'running'],
  });

  expect(bound).toEqual({
    values: ['many', 'running'],
    source: 'load',
    unproven: true,
  });
});

test('DEV-83 a column that a rule only mentions is not taken for a fixed list', async () => {
  const bound = await values.bind({
    text: 'select * from load_probe where kind = $1',
    values: ['b'],
  });

  expect(bound.values).toEqual(['a']);
});
