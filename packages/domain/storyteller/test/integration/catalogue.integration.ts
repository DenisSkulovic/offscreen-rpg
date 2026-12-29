// Whom each list shows which profiles, on PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'vitest';
import { builtin } from '../fixtures/builtin-content.js';
import { content, StorytellerWorld } from '../fixtures/storyteller-world.js';

// A list shows what is public or built in to everyone, so each case has a database of its own.
let world: StorytellerWorld;
beforeEach(async () => {
  world = await StorytellerWorld.open();
});
afterEach(async () => {
  await world.close();
});

async function listed(
  actorId: string,
  status: 'active' | 'archived' = 'active',
) {
  const page = await world.services.reading.list(world.db, actorId, { status });
  assert.ok('items' in page);
  return page.items;
}
const listedIds = async (...of: Parameters<typeof listed>) =>
  (await listed(...of)).map((item) => item.id);

async function selectable(actorId: string) {
  const page = await world.services.reading.listSelectable(
    world.db,
    actorId,
    {},
  );
  assert.ok('items' in page);
  return page.items;
}

test('STL-17 archived profiles are listed to their owners alone', async () => {
  const profile = await world.newProfile('owner');
  await world.makePublic('owner', profile);
  await world.share('owner', profile, 'co-owner', 'OWNER');
  await world.share('owner', profile, 'editor', 'EDITOR');
  await world.archive('owner', profile);
  await world.newProfile('owner');
  await world.publish(builtin('novelist'));
  await world.services.builtins.setArchived(world.db, 'novelist', true);

  assert.deepEqual(await listedIds('owner', 'archived'), [profile.profileId]);
  assert.deepEqual(await listedIds('co-owner', 'archived'), [
    profile.profileId,
  ]);
  assert.deepEqual(await listedIds('editor', 'archived'), []);
  assert.deepEqual(await listedIds('stranger', 'archived'), []);
});

test('STL-18 STL-40 STL-17 the active list shows what is one’s own, shared, public or built in, and nothing private or archived', async () => {
  const own = await world.newProfile('reader');
  const shared = await world.newProfile('owner');
  await world.share('owner', shared, 'reader', 'READER');
  const open = await world.newProfile('owner');
  await world.makePublic('owner', open);
  const novelist = await world.publish(builtin('novelist'));
  await world.newProfile('owner');
  await world.archive('reader', await world.newProfile('reader'));

  assert.deepEqual(
    (await listedIds('reader')).sort(),
    [own, shared, open, novelist].map((pin) => pin.profileId).sort(),
  );
});

test('STL-18 a list entry describes the head revision', async () => {
  const first = await world.newProfile('owner');
  const head = await world.saveOver('owner', first, {
    ...content('Two.'),
    name: 'Renamed',
  });
  const [entry] = await listed('owner');
  assert.equal(entry?.headRevisionId, head.revisionId);
  assert.equal(entry.headRevision, 2);
  assert.equal(entry.name, 'Renamed');
});

test('STL-9 STL-20 a profile is offered for a new story to its owner, and not to its editor', async () => {
  const mine = await world.newProfile('owner');
  await world.share('owner', mine, 'editor', 'EDITOR');
  assert.deepEqual(
    (await selectable('owner')).map((item) => item.profileId),
    [mine.profileId],
  );
  assert.deepEqual(await selectable('editor'), []);
});

test('STL-9 a selectable entry carries the instructions of its head revision, and no other catalogue read does', async () => {
  await world.publish(builtin('observer'));
  const advanced = 'You observe more.\n';
  await world.publish(
    builtin('observer', { sourceSequence: 2, body: advanced }),
  );
  assert.deepEqual(
    (await selectable('stranger')).map((item) => item.instructions),
    [advanced],
  );
  assert.equal(
    JSON.stringify(await listed('stranger')).includes('You observe more.'),
    false,
  );
});

test('STL-64 profiles made at the same instant are paged once each, without those of others', async () => {
  const mine: string[] = [];
  for (let n = 0; n < 3; n += 1) {
    mine.push((await world.newProfile('owner')).profileId);
    await world.newProfile('other');
  }
  await world.database.admin.query(
    `update storyteller_profile set created_at = '2026-12-09 10:00:00.123456+00'`,
  );
  const pages: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await world.services.reading.list(world.db, 'owner', {
      limit: 2,
      ...(cursor === undefined ? {} : { cursor }),
    });
    assert.ok('items' in page);
    pages.push(page.items.map((item) => item.id));
    cursor = page.nextCursor;
  } while (cursor !== undefined && pages.length < 5);
  const [a = '', b = '', c = ''] = mine.sort();
  assert.deepEqual(pages, [[a, b], [c]]);
});

/** The pages of the selectable list, by their profile ids. */
async function selectablePages(actorId: string, limit: number) {
  const pages: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await world.services.reading.listSelectable(
      world.db,
      actorId,
      {
        limit,
        ...(cursor === undefined ? {} : { cursor }),
      },
    );
    assert.ok('items' in page);
    pages.push(page.items.map((item) => item.profileId));
    cursor = page.nextCursor;
  } while (cursor !== undefined && pages.length < 10);
  return pages;
}

test('STL-9 STL-40 STL-64 built-in and own profiles are offered in one order, and no profile of another appears or shifts a page', async () => {
  const offered: { profileId: string }[] = [];
  offered.push(await world.newProfile('owner'));
  const secret = await world.newProfile('other');
  offered.push(await world.publish(builtin('novelist')));
  const shared = await world.newProfile('other');
  await world.share('other', shared, 'owner', 'EDITOR');
  offered.push(await world.newProfile('owner'));
  const open = await world.newProfile('other');
  await world.makePublic('other', open);
  offered.push(await world.publish(builtin('observer')));
  await world.archive('owner', await world.newProfile('owner'));
  offered.push(await world.newProfile('owner'));

  const ids = offered.map((pin) => pin.profileId);
  assert.deepEqual(await selectablePages('owner', 2), [
    ids.slice(0, 2),
    ids.slice(2, 4),
    ids.slice(4),
  ]);
  assert.equal(
    (await selectablePages('owner', 50)).flat().includes(secret.profileId),
    false,
  );

  // Of one instant, the id alone decides, also across built-ins and own ones.
  await world.database.admin.query(
    `update storyteller_profile set created_at = '2026-12-09 10:00:00.123456+00'`,
  );
  const sorted = [...ids].sort();
  assert.deepEqual(await selectablePages('owner', 2), [
    sorted.slice(0, 2),
    sorted.slice(2, 4),
    sorted.slice(4),
  ]);
});

test('STL-19 the default is the newest revision of the novelist', async () => {
  await world.publish(builtin('observer'));
  await world.publish(builtin('novelist'));
  const head = await world.publish(
    builtin('novelist', { sourceSequence: 2, body: 'You narrate anew.\n' }),
  );
  const found = await world.services.pins.findDefault(world.db);
  assert.ok(found.status === 'available');
  assert.deepEqual(found.pin, head);
});

test('STL-19 STL-20 STL-17 an archived novelist is neither the default nor selectable, and another built-in still is', async () => {
  const novelist = await world.publish(builtin('novelist'));
  const observer = await world.publish(builtin('observer'));
  await world.services.builtins.setArchived(world.db, 'novelist', true);
  assert.deepEqual(await world.services.pins.findDefault(world.db), {
    status: 'unavailable',
  });
  assert.deepEqual(
    (await selectable('stranger')).map((item) => item.profileId),
    [observer.profileId],
  );
  assert.deepEqual(await world.select('stranger', novelist), {
    status: 'not-available',
  });
  assert.deepEqual(await world.select('stranger', observer), {
    status: 'selectable',
    pin: observer,
  });
});
