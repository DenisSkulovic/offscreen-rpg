// The upgrade that took the skills out of the built-in Storytellers. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import type { Client } from 'pg';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';

let fx: TestDatabase;
beforeAll(async () => {
  fx = await createTestDatabase({ upTo: '0035_retire_prepared_passages' });
});
afterAll(async () => {
  await fx.close();
});

const sha256 = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** A skill version of these files, stored as the Storyteller stores one. */
async function seedSkill(
  admin: Client,
  name: string,
  files: readonly string[],
) {
  const id = randomUUID();
  const entries: Record<string, { blobHash: string }> = {};
  for (const [index, content] of files.entries()) {
    const hash = sha256(content);
    await admin.query(
      `insert into skill_blob (hash, content, size) values ($1, $2, $3) on conflict do nothing`,
      [hash, content, Buffer.byteLength(content)],
    );
    entries[`file-${String(index)}.md`] = { blobHash: hash };
  }
  await admin.query(
    `insert into skill_version (id, name, version, digest, tree) values ($1, $2, 1, $3, $4)`,
    [id, name, sha256(name), JSON.stringify({ entries })],
  );
  return id;
}

/** A profile with one revision that selects these skill versions. */
async function seedRevision(
  admin: Client,
  builtinKey: string | null,
  skillVersionIds: readonly string[],
) {
  const profileId = randomUUID();
  const revisionId = randomUUID();
  await admin.query(
    `insert into storyteller_profile (id, kind, builtin_key) values ($1, $2, $3)`,
    [profileId, builtinKey === null ? 'custom' : 'builtin', builtinKey],
  );
  await admin.query(
    `insert into storyteller_profile_revision
       (id, profile_id, revision, name, description, body, body_sha256, presentation, created_by)
     values ($1, $2, 1, 'P', 'd', 'b', $3, '{}', 'seed')`,
    [revisionId, profileId, sha256('b')],
  );
  for (const skillVersionId of skillVersionIds) {
    await admin.query(
      `insert into storyteller_profile_revision_skill (profile_revision_id, skill_version_id) values ($1, $2)`,
      [revisionId, skillVersionId],
    );
  }
  return revisionId;
}

test('STL-8 0036 removes the built-in skill links with the skills and bytes only they used, and keeps a participant’s own', async () => {
  const { admin } = fx;
  const guide = await seedSkill(admin, 'guide', ['guide only', 'shared']);
  const copied = await seedSkill(admin, 'copied', ['copied']);
  const own = await seedSkill(admin, 'own', ['shared', 'own only']);
  await seedRevision(admin, 'novelist', [guide, copied]);
  const custom = await seedRevision(admin, null, [copied, own]);
  await fx.migrate();

  const links = await admin.query<{ revision: string; skill: string }>(
    `select profile_revision_id as revision, skill_version_id as skill
     from storyteller_profile_revision_skill order by 2`,
  );
  assert.deepEqual(
    links.rows,
    [copied, own].sort().map((skill) => ({ revision: custom, skill })),
  );
  const versions = await admin.query<{ name: string }>(
    'select name from skill_version order by name',
  );
  assert.deepEqual(versions.rows, [{ name: 'copied' }, { name: 'own' }]);
  const blobs = await admin.query<{ content: string }>(
    'select content from skill_blob order by content',
  );
  assert.deepEqual(blobs.rows, [
    { content: 'copied' },
    { content: 'own only' },
    { content: 'shared' },
  ]);
});
