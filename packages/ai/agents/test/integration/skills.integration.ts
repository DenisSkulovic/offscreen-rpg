// The stored skills on a real PostgreSQL: what is read back, and what the applications' login may do.
// Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { afterEach, beforeEach, test } from 'vitest';
import { skillVersion } from '../../src/db/tables/index.js';
import { createSkillService } from '../../src/public/skills.index.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';

const skills = createSkillService();
let database: TestDatabase;
beforeEach(async () => {
  database = await createTestDatabase();
});
afterEach(async () => {
  await database.close();
});

test('AGT-190 AGT-193 the same files give the same version, tree and bytes; only the versions asked for are readable', async () => {
  const { db } = database;
  const files = {
    'craft/SKILL.md': skillMd('craft'),
    'craft/references/a.md': '# A\nExact bytes: é 😀\n',
  };
  const prepared = await skills.prepare(memorySource(files), 'craft');
  assert.equal(prepared.status, 'prepared');
  const published = await skills.publish(db, memorySource(files), 'craft');
  assert.ok(
    published.status === 'published' &&
      published.digest === prepared.skill.digest,
  );
  const [row] = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.id, published.skillVersionId));
  assert.deepEqual(row?.tree, JSON.parse(JSON.stringify(prepared.skill.tree)));

  const other = await skills.publish(
    db,
    memorySource({ 'tone/SKILL.md': skillMd('tone') }),
    'tone',
  );
  assert.equal(other.status, 'published');

  const source = await skills.openSkills(db, [published.skillVersionId]);
  for (const [path, content] of Object.entries(files)) {
    assert.equal(await source.readFile(`/${path}`), content);
  }
  assert.equal(await source.exists('/tone/SKILL.md'), false);
  assert.deepEqual(
    (await source.readdir('/')).map((entry) => entry.name),
    ['craft'],
  );
  // A missing version is an integrity failure, never a silent subset.
  await assert.rejects(
    skills.openSkills(db, [published.skillVersionId, crypto.randomUUID()]),
    /missing/,
  );
  // The same bytes share one blob; the identical content republishes as the same version.
  const republished = await skills.publish(db, memorySource(files), 'craft');
  assert.ok(
    republished.status === 'published' &&
      republished.skillVersionId === published.skillVersionId,
  );
  const [first] = Object.values(prepared.skill.tree.entries);
  assert.ok(first);
  const blobs = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from skill_blob where hash = ${first.blobHash}`,
  );
  assert.equal(blobs.rows[0]?.n, 1);
});

test('AGT-192 the runtime login can neither change nor delete a skill version or a file', async () => {
  const runtime = await database.openClient('runtime');
  const allowed: string[] = [];
  for (const [table, column] of [
    ['skill_version', 'name'],
    ['skill_blob', 'content'],
  ] as const) {
    for (const statement of [
      `update ${table} set ${column} = ${column}`,
      `delete from ${table}`,
      `truncate ${table}`,
    ]) {
      await runtime.query(statement).then(
        () => allowed.push(statement),
        (error: unknown) => {
          assert.equal(Reflect.get(Object(error), 'code'), '42501', statement);
        },
      );
    }
  }
  assert.deepEqual(allowed, []);
});
