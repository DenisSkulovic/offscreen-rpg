import assert from 'node:assert/strict';
import { test } from 'vitest';
import { areaMaps, withoutPublic } from './data-map.ts';

const table = (name: string, ...targets: string[]) => {
  const pointers = targets.map(
    (target) =>
      [
        `${name}_${target}_fkey`,
        { type: 'FOREIGN KEY', targetTableName: target },
      ] as const,
  );
  return {
    name,
    constraints: {
      [`${name}_pkey`]: { type: 'PRIMARY KEY', columnNames: ['id'] },
      ...Object.fromEntries(pointers),
    },
  };
};
const schemaOf = (...tables: ReturnType<typeof table>[]) => ({
  tables: Object.fromEntries(tables.map((entry) => [entry.name, entry])),
  enums: {},
});

test('DEV-24 an area shows its own tables and the ones they point to, and no line to a table it does not show', () => {
  const { maps } = areaMaps(
    schemaOf(
      table('story', 'document_collection'),
      table('story_step', 'story'),
      table('document_collection', 'user'),
      table('user'),
    ),
  );
  const stories = maps.find((map) => map.area === 'stories');
  assert.ok(stories);
  const { tables } = stories.schema;
  assert.deepEqual(Object.keys(tables), [
    'story',
    'story_step',
    'document_collection',
  ]);
  assert.equal(stories.own, 2);
  assert.deepEqual(Object.keys(tables.document_collection?.constraints ?? {}), [
    'document_collection_pkey',
  ]);
});

test('DEV-24 the map of all holds every table, and a table of no area is named', () => {
  const schema = schemaOf(table('story'), table('something_new'));
  const { maps, unplaced } = areaMaps(schema);
  assert.equal(maps[0].area, 'all');
  assert.deepEqual(maps[0].schema, schema);
  assert.deepEqual(unplaced, ['something_new']);
});

test('DEV-24 storyteller tables are not taken for story tables', () => {
  const { maps } = areaMaps(schemaOf(table('storyteller_profile')));
  assert.equal(
    maps.some((map) => map.area === 'stories'),
    false,
  );
  assert.equal(maps.find((map) => map.area === 'storyteller')?.own, 1);
});

test('DEV-24 the tables of agents and of the skills they keep are one area, not the storytellers one', () => {
  const { maps, unplaced } = areaMaps(
    schemaOf(
      table('storyteller_profile'),
      table('skill_version'),
      table('skill_blob'),
      table('agent_turn'),
    ),
  );
  assert.equal(maps.find((map) => map.area === 'agents')?.own, 3);
  assert.equal(maps.find((map) => map.area === 'storyteller')?.own, 1);
  assert.deepEqual(unplaced, []);
});

test('DEV-24 names lose the public schema and keep any other', () => {
  assert.equal(
    withoutPublic(
      '{"name":"public.story","def":"FOREIGN KEY (a) REFERENCES public.b(id)","other":"admin.access_audit"}',
    ),
    '{"name":"story","def":"FOREIGN KEY (a) REFERENCES b(id)","other":"admin.access_audit"}',
  );
});
