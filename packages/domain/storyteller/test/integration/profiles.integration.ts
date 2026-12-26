// Making, changing, copying and selecting a profile, on PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  storytellerProfile,
  storytellerProfileRevision,
} from '../../src/db/tables/index.js';
import { builtin, withFixtureSkills } from '../fixtures/builtin-content.js';
import {
  content,
  revisionOf,
  StorytellerWorld,
} from '../fixtures/storyteller-world.js';

let world: StorytellerWorld;
beforeAll(async () => {
  world = await StorytellerWorld.open();
});
afterAll(async () => {
  await world.close();
});

test('STL-10 a created profile is read by its first owner as revision 1 with the text it was given', async () => {
  const pin = await world.newProfile('u-create', content('Narrate wryly.'));
  const view = await world.services.reading.getProfile(
    world.db,
    'u-create',
    pin.profileId,
  );
  assert.ok(view.status === 'ok');
  assert.equal(view.value.role, 'OWNER');
  assert.equal(view.value.head.id, pin.revisionId);
  assert.equal(view.value.head.revision, 1);
  assert.equal(view.value.head.body, 'Narrate wryly.');
});

test('STL-34 two competing saves from one expected revision: exactly one wins, the head is revision 2', async () => {
  const pin = await world.newProfile('u-cas');
  const save = (body: string) => () =>
    world.services.changes.save(world.db, {
      actorId: 'u-cas',
      profileId: pin.profileId,
      requestKey: randomUUID(),
      expectedRevisionId: pin.revisionId,
      content: content(body),
    });
  const [a, b] = await world.inLine(pin, save('Edit A.'), save('Edit B.'));
  assert.deepEqual(b, {
    status: 'stale-revision',
    headRevisionId: revisionOf(a),
  });
  const rows = await world.db
    .select()
    .from(storytellerProfileRevision)
    .where(eq(storytellerProfileRevision.profileId, pin.profileId));
  assert.deepEqual(rows.map((r) => r.revision).sort(), [1, 2]);
});

test('STL-12 restore appends the old content as a new revision and leaves the history as it was', async () => {
  const first = await world.newProfile('u-rst', content('Version one.'));
  const second = await world.saveOver('u-rst', first, content('Version two.'));
  const restored = await world.services.changes.restore(world.db, {
    actorId: 'u-rst',
    profileId: first.profileId,
    requestKey: randomUUID(),
    expectedRevisionId: second.revisionId,
    sourceRevisionId: first.revisionId,
  });
  assert.equal(restored.status, 'applied');
  const history = await world.services.reading.listHistory(
    world.db,
    'u-rst',
    first.profileId,
  );
  assert.ok(history.status === 'ok');
  assert.deepEqual(
    history.items.map((item) => [item.revision, item.body]),
    [
      [3, 'Version one.'],
      [2, 'Version two.'],
      [1, 'Version one.'],
    ],
  );
});

test('STL-14 a sole owner cannot demote themselves or leave', async () => {
  const { profileId } = await world.newProfile('u-last');
  const demote = await world.services.changes.setMember(world.db, {
    actorId: 'u-last',
    profileId,
    requestKey: randomUUID(),
    targetUserId: 'u-last',
    role: 'EDITOR',
  });
  assert.equal(demote.status, 'last-owner');
  const leave = await world.services.changes.removeMember(world.db, {
    actorId: 'u-last',
    profileId,
    requestKey: randomUUID(),
    targetUserId: 'u-last',
  });
  assert.equal(leave.status, 'last-owner');
});

test('STL-14 STL-38 of two owners removing each other at once one stays', async () => {
  const pin = await world.newProfile('o1-last');
  await world.share('o1-last', pin, 'o2-last', 'OWNER');
  const remove = (actorId: string, targetUserId: string) => () =>
    world.services.changes.removeMember(world.db, {
      actorId,
      profileId: pin.profileId,
      requestKey: randomUUID(),
      targetUserId,
    });
  const [a, b] = await world.inLine(
    pin,
    remove('o1-last', 'o2-last'),
    remove('o2-last', 'o1-last'),
  );
  assert.deepEqual([a.status, b.status], ['applied', 'not-available']);
  const owners = await world.db.execute<{ n: number }>(
    sql`select count(*)::int as n from storyteller_profile_member where profile_id = ${pin.profileId} and role = 'OWNER'`,
  );
  assert.equal(owners.rows[0]?.n, 1);
});

test('STL-15 enabling public read waits for a save in flight and never exposes the revision it did not see', async () => {
  const pin = await world.newProfile('u-vser');
  const [saved, visibility] = await world.inLine(
    pin,
    () =>
      world.services.changes.save(world.db, {
        actorId: 'u-vser',
        profileId: pin.profileId,
        requestKey: randomUUID(),
        expectedRevisionId: pin.revisionId,
        content: content('Unseen.'),
      }),
    () =>
      world.services.changes.setVisibility(world.db, {
        actorId: 'u-vser',
        profileId: pin.profileId,
        requestKey: randomUUID(),
        isPublic: true,
        expectedRevisionId: pin.revisionId,
      }),
  );
  assert.deepEqual(visibility, {
    status: 'stale-revision',
    headRevisionId: revisionOf(saved),
  });
  const [root] = await world.db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, pin.profileId));
  assert.equal(root?.isPublic, false);
});

test('STL-16 a copy of a built-in carries its body and its skills', async () => {
  const release = await withFixtureSkills(builtin('copied'), [
    'scene-beats',
    'voice-tags',
  ]);
  const source = await world.publish(release);
  const copy = await world.services.creation.clone(world.db, {
    actorId: 'u-copy',
    requestKey: randomUUID(),
    sourceProfileId: source.profileId,
    sourceRevisionId: source.revisionId,
  });
  assert.ok(copy.status === 'applied');
  const original = await world.services.pins.readRevision(world.db, source);
  const copied = await world.services.pins.readRevision(world.db, {
    profileId: copy.profileId,
    revisionId: revisionOf(copy),
  });
  assert.equal(original.skillVersionIds.length, 2);
  assert.deepEqual(copied.skillVersionIds, original.skillVersionIds);
  assert.equal(copied.body, release.body);
});

test('STL-36 concurrent clone with one key creates exactly one copy', async () => {
  const src = await world.newProfile('u-csrc');
  await world.share('u-csrc', src, 'u-cc', 'READER');
  const input = {
    actorId: 'u-cc',
    requestKey: randomUUID(),
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const clone = () => world.services.creation.clone(world.db, input);
  const [a, b] = await world.inLine(src, clone, clone);
  assert.ok(a.status === 'applied' && b.status === 'applied');
  assert.equal(a.profileId, b.profileId);
  const owned = await world.db.execute<{ n: number }>(
    sql`select count(*)::int as n from storyteller_profile_member where user_id = 'u-cc' and role = 'OWNER'`,
  );
  assert.equal(owned.rows[0]?.n, 1);
});

test('STL-20 an owner selects a revision of their own profile', async () => {
  const pin = await world.newProfile('u-sel');
  assert.deepEqual(await world.select('u-sel', pin), {
    status: 'selectable',
    pin,
  });
});

test('STL-20 STL-40 STL-68 a pin that joins a profile one may select with another person’s private revision is not available', async () => {
  const own = await world.newProfile('u-graft');
  const secret = await world.newProfile('u-secret');
  assert.deepEqual(
    await world.select('u-graft', {
      profileId: own.profileId,
      revisionId: secret.revisionId,
    }),
    { status: 'not-available' },
  );
});
