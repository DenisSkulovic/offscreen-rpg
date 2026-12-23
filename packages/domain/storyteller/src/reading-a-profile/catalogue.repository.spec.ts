import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, profileId } from '../../test/fixtures/scripted-profiles.js';
import { CatalogueRepository } from './catalogue.repository.js';

const catalogue = new CatalogueRepository();
const at = '2026-12-09 10:00:00+00';

test('STL-18 the active list offers built-in and public profiles beside those shared with the caller, and no archived one', async () => {
  const { db, queries } = scriptedDatabase([
    {
      statement: '"storyteller_profile_member"."user_id" is not null',
      values: ['alice', false, 'builtin', true, 51],
    },
  ]);
  await catalogue.listProfiles(db, 'alice', {
    status: 'active',
    limit: 50,
    after: undefined,
  });
  assert.match(
    queries()[0]?.text ?? '',
    /order by "storyteller_profile"\."created_at" asc, "storyteller_profile"\."id" asc/,
  );
});

test('STL-18 STL-17 the archived list asks only for custom profiles the caller owns, and continues after its last entry', async () => {
  const { db } = scriptedDatabase([
    {
      statement:
        '("storyteller_profile"."created_at", "storyteller_profile"."id") > (',
      values: ['alice', true, 'custom', 'OWNER', at, id(1), 2],
    },
  ]);
  await catalogue.listProfiles(db, 'alice', {
    status: 'archived',
    limit: 1,
    after: [at, id(1)],
  });
});

test('STL-18 STL-20 only active built-ins and profiles the caller owns are selectable', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', false, 'builtin', 'OWNER', 2],
    },
  ]);
  await catalogue.listSelectable(db, 'alice', { limit: 1, after: undefined });
});

test('STL-19 the built-in head is found by its root id and key', async () => {
  const { db } = scriptedDatabase([
    { statement: 'select max(h.revision)', values: [profileId, 'novelist'] },
  ]);
  assert.equal(
    await catalogue.findBuiltinHead(db, profileId, 'novelist'),
    undefined,
  );
});
