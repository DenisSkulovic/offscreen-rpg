import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { PostgresBlobStore } from './skill-blob-store.repository.js';
import { SkillRepository } from './skill.repository.js';

const entry = {
  hash: 'h',
  content: 'x',
  size: 1,
  createdAt: new Date(0),
};

test('STL-32 the blob store has no deletion path', async () => {
  const { db, queries } = scriptedDatabase();
  const store = new PostgresBlobStore(db, new SkillRepository());
  await assert.rejects(store.delete(), /never deleted/);
  await assert.rejects(store.dangerouslyClearAll(), /never cleared/);
  assert.deepEqual(queries(), []);
});

test('STL-30 storing or reading no blob asks the database nothing', async () => {
  const { db, queries } = scriptedDatabase();
  const store = new PostgresBlobStore(db, new SkillRepository());
  await store.init();
  await store.putMany([]);
  assert.equal((await store.getMany([])).size, 0);
  assert.deepEqual(queries(), []);
});

test('STL-30 one blob is written and read through the given client and repository', async () => {
  const { db } = scriptedDatabase();
  const written: unknown[] = [];
  const store = new PostgresBlobStore(db, {
    insertBlobs: (client, entries) => {
      written.push(client, entries);
      return Promise.resolve();
    },
    findBlobs: (_client, hashes) =>
      Promise.resolve(
        new Map(hashes.filter((h) => h === 'h').map((h) => [h, entry])),
      ),
  });
  await store.put(entry);
  assert.deepEqual(written, [db, [entry]]);
  assert.equal(await store.get('h'), entry);
  assert.equal(await store.get('other'), null);
  assert.equal(await store.has('h'), true);
  assert.equal(await store.has('other'), false);
});
