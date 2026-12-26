// Reading what a profile was, on PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { sql } from 'drizzle-orm';
import { content, StorytellerWorld } from '../fixtures/storyteller-world.js';

let world: StorytellerWorld;
beforeAll(async () => {
  world = await StorytellerWorld.open();
});
afterAll(async () => {
  await world.close();
});

test('STL-13 STL-64 history pages hold every revision once, newest first, though one is added between them', async () => {
  let head = await world.newProfile('u-hist');
  const { profileId } = head;
  for (const n of [2, 3, 4, 5]) {
    head = await world.saveOver(
      'u-hist',
      head,
      content(`Revision ${String(n)}.`),
    );
  }
  const page = async (cursor?: string) => {
    const read = await world.services.reading.listHistory(
      world.db,
      'u-hist',
      profileId,
      { limit: 2, ...(cursor === undefined ? {} : { cursor }) },
    );
    assert.ok(read.status === 'ok');
    return {
      revisions: read.items.map((item) => item.revision),
      next: read.nextCursor,
    };
  };
  const first = await page();
  await world.saveOver('u-hist', head, content('Revision 6.'));
  const second = await page(first.next);
  const third = await page(second.next);
  assert.deepEqual(
    [first.revisions, second.revisions, third.revisions],
    [[5, 4], [3, 2], [1]],
  );
  assert.equal(third.next, undefined);
});

test('STL-13 every revision of a history page has its own skills, sorted, and none when it has none', async () => {
  const a = await world.newSkill('hist-alpha');
  const b = await world.newSkill('hist-beta');
  const c = await world.newSkill('hist-gamma');
  const first = await world.newProfile('u-hs');
  const second = await world.saveOver('u-hs', first, content('Two.', [b]));
  await world.saveOver('u-hs', second, content('Three.', [c, a, b]));
  const history = await world.services.reading.listHistory(
    world.db,
    'u-hs',
    first.profileId,
  );
  assert.ok(history.status === 'ok');
  assert.deepEqual(
    history.items.map((item) => item.skillVersionIds),
    [[a, b, c].sort(), [b], []],
  );
});

test('STL-5 a revision number resolves to the pin of that profile, also when it is archived', async () => {
  const first = await world.newProfile('u-pin');
  const second = await world.saveOver('u-pin', first, content('Two.'));
  const other = await world.newProfile('u-pin');
  await world.saveOver('u-pin', other, content('Other two.'));
  await world.archive('u-pin', first);
  const find = (revision: number) =>
    world.services.pins.findPin(world.db, {
      profileId: first.profileId,
      revision,
    });
  assert.deepEqual(
    [await find(1), await find(2), await find(3)],
    [first, second, undefined],
  );
});

/** The promise's value, or a rejection once `ms` passes, so a lock holder can still release. */
const within = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`still pending after ${String(ms)} ms`));
      }, ms).unref();
    }),
  ]);

test('STL-35 STL-39 a membership removal in flight serializes with single-profile reads; the catalogue reads its committed snapshot', async () => {
  const p = await world.newProfile('u-own');
  await world.share('u-own', p, 'u-rdr', 'READER');
  assert.equal(
    (await world.services.reading.getProfile(world.db, 'u-rdr', p.profileId))
      .status,
    'ok',
  );

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  // The same lock order as a membership mutation: root FOR UPDATE, then the member row.
  const removal = world.db.transaction(async (tx) => {
    await tx.execute(
      sql`select 1 from storyteller_profile where id = ${p.profileId} for update`,
    );
    await tx.execute(
      sql`delete from storyteller_profile_member where profile_id = ${p.profileId} and user_id = 'u-rdr'`,
    );
    held();
    await gate;
  });
  await holding;
  const reads: Promise<unknown>[] = [];
  try {
    reads.push(
      world.services.reading.getProfile(world.db, 'u-rdr', p.profileId),
      world.services.reading.listHistory(world.db, 'u-rdr', p.profileId),
      world.services.reading.getRevision(
        world.db,
        'u-rdr',
        p.profileId,
        p.revisionId,
      ),
    );
    await world.database.waitUntilBlocked(3);
    // Catalogue snapshot: the uncommitted removal neither delays the page nor
    // hides the entry authorized by the last committed state. Bounded, so a
    // regression that blocks the page fails here instead of holding the lock.
    const catalogue = world.services.reading.list(world.db, 'u-rdr');
    reads.push(catalogue);
    const during = await within(catalogue, 5_000);
    assert.ok(
      'items' in during && during.items.some((item) => item.id === p.profileId),
    );
    release();
    await removal;
    assert.deepEqual(await Promise.all(reads.slice(0, 3)), [
      { status: 'not-available' },
      { status: 'not-available' },
      { status: 'not-available' },
    ]);
  } finally {
    release();
    await removal.catch(() => undefined);
    // Drain every started read, so none outlives the test on a pool connection.
    await Promise.allSettled(reads);
  }
  // After the commit a fresh page excludes it, and selection checks current state.
  const committed = await world.services.reading.list(world.db, 'u-rdr');
  assert.ok(
    'items' in committed &&
      !committed.items.some((item) => item.id === p.profileId),
  );
  assert.deepEqual(
    await world.db.transaction((tx) =>
      world.services.pins.requireSelectable(tx, 'u-rdr', {
        profileId: p.profileId,
        revisionId: p.revisionId,
      }),
    ),
    { status: 'not-available' },
  );
});
