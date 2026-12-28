import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { skillBlob } from '../db/tables/index.js';
import { SkillRepository } from './skill.repository.js';

const skills = new SkillRepository();
const at = '2026-12-09T10:00:00.000Z';

test('AGT-190 version numbering of one name is serialized by a lock on that name', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'pg_advisory_xact_lock(hashtextextended($1, 0))',
      values: ['skill_version:pacing'],
    },
  ]);
  await db.transaction((tx) => skills.lockName(tx, 'pacing'));
});

test('AGT-190 the highest version of a name without one is zero', async () => {
  const { db } = scriptedDatabase([
    { statement: 'coalesce(max(', values: ['pacing'] },
  ]);
  assert.equal(
    await db.transaction((tx) => skills.findHighestVersion(tx, 'pacing')),
    0,
  );
});

test('AGT-190 asking for no version and storing or reading no blob asks the database nothing', async () => {
  const { db, queries } = scriptedDatabase();
  assert.deepEqual(await skills.listByIds(db, []), []);
  await skills.insertBlobs(db, []);
  assert.equal((await skills.findBlobs(db, [])).size, 0);
  assert.deepEqual(queries(), []);
});

test('AGT-192 a stored blob is never rewritten, and reads back as it was given', async () => {
  const entry = {
    hash: 'h',
    content: 'é',
    size: 2,
    createdAt: new Date(at),
  };
  const typed = { ...entry, hash: 'i', mimeType: 'text/markdown' };
  const { db } = scriptedDatabase([
    {
      statement: 'on conflict do nothing',
      values: ['h', 'é', 2, null, at, 'i', 'text/markdown'],
    },
    {
      statement: 'from "skill_blob"',
      values: ['h', 'i'],
      answer: storedRows([
        storedRow(skillBlob, {
          hash: 'h',
          content: 'é',
          size: 2,
          created_at: at,
        }),
        storedRow(skillBlob, {
          hash: 'i',
          content: 'é',
          size: 2,
          mime_type: 'text/markdown',
          created_at: at,
        }),
      ]),
    },
  ]);
  await skills.insertBlobs(db, [entry, typed]);
  assert.deepEqual(
    await skills.findBlobs(db, ['h', 'i']),
    new Map([
      ['h', entry],
      ['i', typed],
    ]),
  );
});
