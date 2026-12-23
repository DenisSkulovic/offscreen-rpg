// Specification: what a start and the start offer carry (SP-11, SP-200).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { catalogueProfilesSchema } from './catalogue.schema.js';

it('SP-222 a catalogue entry carries the profile’s instructions', () => {
  const entry = {
    profileId: '00000000-0000-4000-8000-000000000001',
    headRevisionId: '00000000-0000-4000-8000-000000000002',
    headRevision: 1,
    kind: 'builtin',
    builtinKey: null,
    name: 'Novelist',
    description: 'd',
    presentation: {},
  };
  const page = (item: object) =>
    catalogueProfilesSchema.safeParse({ default: null, items: [item] });
  assert.ok(page({ ...entry, instructions: 'Write.' }).success);
  assert.ok(!page(entry).success);
});
