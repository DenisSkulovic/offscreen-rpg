import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  alice,
  id,
  member,
  root,
  steps,
  storyId,
} from '../../test/fixtures/scripted.js';
import { StoryRepository } from '../story/story.repository.js';
import { MemberRepository } from './member.repository.js';
import { MembershipService } from './membership.service.js';
import { AuthorityDenied } from './participant.errors.js';

const service = new MembershipService(
  new StoryRepository(),
  new MemberRepository(),
);

test('STY-25 STY-44 Participation: read and play each need their own capability, and an absent member is refused like one without it', async () => {
  for (const check of [
    service.requireCurrentLocked.bind(service),
    service.requireCurrent.bind(service),
  ]) {
    for (const [can, capability, granted] of [
      [[false, true, false], 'read', true],
      [[false, false, true], 'play', true],
      [[true, true, false], 'play', false],
      [[true, false, true], 'read', false],
      [undefined, 'read', false],
    ] as const) {
      const { db } = scriptedDatabase([member('bob', can)]);
      const checked = db.transaction((tx) =>
        check(tx, { storyId, userId: 'bob', capability }),
      );
      await (granted ? checked : assert.rejects(checked, AuthorityDenied));
    }
  }
});

test('STY-61 a check reads the right anew each time, so one that was taken away is not granted again', async () => {
  const check = (canPlay: boolean) =>
    scriptedDatabase([member('bob', [false, true, canPlay])]).db.transaction(
      (tx) =>
        service.requireCurrent(tx, {
          storyId,
          userId: 'bob',
          capability: 'play',
        }),
    );
  await check(true);
  await assert.rejects(check(false), AuthorityDenied);
});

test('STY-61 the current check share-locks the member row, and the snapshot read locks nothing', async () => {
  for (const [check, select] of [
    [
      service.requireCurrentLocked.bind(service),
      'select story_member for share',
    ],
    [service.requireCurrent.bind(service), 'select story_member'],
  ] as const) {
    const { db, statements } = scriptedDatabase([
      member('bob', [false, true, false]),
    ]);
    await db.transaction((tx) =>
      check(tx, { storyId, userId: 'bob', capability: 'read' }),
    );
    assert.deepEqual(steps(statements), ['begin', select, 'commit']);
  }
});

test('STY-25 the current check validates its input before any query', async () => {
  const { db, statements } = scriptedDatabase();
  await db.transaction(async (tx) => {
    for (const check of [
      service.requireCurrentLocked.bind(service),
      service.requireCurrent.bind(service),
    ]) {
      await assert.rejects(() =>
        check(tx, { storyId: 'nope', userId: 'u', capability: 'read' }),
      );
      const unknownCapability: unknown = 'admin';
      await assert.rejects(() =>
        Promise.resolve(
          Reflect.apply(check, undefined, [
            tx,
            { storyId: id(3), userId: 'u', capability: unknownCapability },
          ]),
        ),
      );
    }
  });
  assert.deepEqual(steps(statements), ['begin', 'commit']);
});

const admins = (n: number): ExpectedStatement => ({
  statement: 'select count(*) from "story_member"',
  values: [storyId, true],
  answer: [{ n }],
});
const target = { storyId, userId: 'alice' };
const demoted = { ...target, canAdmin: false, canRead: true, canPlay: true };

test('STY-60 Participation: the last administrator is neither removed nor stripped of administration; with another one both apply', async () => {
  const facts = (n: number) => [
    root(1),
    member('alice', [true, true, true]),
    admins(n),
  ];
  const last = scriptedDatabase(facts(1)).db;
  assert.deepEqual(await service.remove(last, alice, target), {
    kind: 'last-admin',
  });
  assert.deepEqual(await service.setCapabilities(last, alice, demoted), {
    kind: 'last-admin',
  });
  const { db } = scriptedDatabase([
    ...facts(2),
    { statement: 'delete from "story_member"', values: [id(3)] },
    { statement: 'update "story_member"', values: [id(3)] },
  ]);
  assert.deepEqual(await service.remove(db, alice, target), {
    kind: 'removed',
  });
  assert.deepEqual(await service.setCapabilities(db, alice, demoted), {
    kind: 'updated',
  });
});

const administrator = member('alice', [true, true, true]);
const bob = (admin: boolean) => member('bob', [admin, true, true], id(4));
const ofBob = { storyId, userId: 'bob' };

test('STY-41 a removal locks the story, the actor, then the target, and deletes the target row in that transaction', async () => {
  const { db, statements } = scriptedDatabase([
    root(1),
    administrator,
    bob(false),
    { statement: 'delete from "story_member"', values: [id(4)], times: 1 },
  ]);
  assert.deepEqual(await service.remove(db, alice, ofBob), {
    kind: 'removed',
  });
  assert.deepEqual(steps(statements), [
    'begin',
    'select story for no key update',
    'select story_member for update',
    'select story_member for update',
    'delete story_member',
    'commit',
  ]);
});

test('STY-26 a change writes the three capabilities asked for to the target row only', async () => {
  const { db, statements } = scriptedDatabase([
    root(1),
    administrator,
    bob(false),
    { statement: 'update "story_member"', values: [id(4)], times: 1 },
  ]);
  assert.deepEqual(
    await service.setCapabilities(db, alice, {
      ...ofBob,
      canAdmin: true,
      canRead: false,
      canPlay: false,
    }),
    { kind: 'updated' },
  );
  assert.deepEqual(statements.at(-2)?.values, [true, false, false, id(4)]);
});

test('STY-60 administrators are counted only when one would be lost', async () => {
  // Counting is no expected statement here, so it would be refused.
  const keeping = scriptedDatabase([
    root(1),
    administrator,
    { statement: 'update "story_member"', values: [id(3)] },
  ]);
  assert.deepEqual(
    await service.setCapabilities(keeping.db, alice, {
      ...demoted,
      canAdmin: true,
    }),
    { kind: 'updated' },
  );
  const demotingAnother = scriptedDatabase([
    root(1),
    administrator,
    bob(false),
    { statement: 'update "story_member"', values: [id(4)] },
  ]);
  assert.deepEqual(
    await service.setCapabilities(demotingAnother.db, alice, {
      ...demoted,
      userId: 'bob',
    }),
    { kind: 'updated' },
  );
});

test('STY-26 STY-44 Participation: a missing story, a non-member, a non-administrator and a missing target all get not-available', async () => {
  for (const facts of [
    [root()],
    [root(1), member('alice')],
    [root(1), member('alice', [false, true, true])],
    [root(1), member('alice', [true, true, true]), member('bob')],
  ]) {
    for (const change of [
      (db: ReturnType<typeof scriptedDatabase>['db']) =>
        service.remove(db, alice, ofBob),
      (db: ReturnType<typeof scriptedDatabase>['db']) =>
        service.setCapabilities(db, alice, { ...demoted, userId: 'bob' }),
    ]) {
      // A write is none of these statements, so it would be refused.
      assert.deepEqual(await change(scriptedDatabase(facts).db), {
        kind: 'not-available',
      });
    }
  }
});

test('STY-47 STY-62 Participation: a member change by a malformed actor or for a malformed target is invalid input before any query', async () => {
  const { db, statements } = scriptedDatabase();
  for (const [actor, input] of [
    [{ userId: '' }, demoted],
    [alice, { ...demoted, storyId: 'nope' }],
  ] as const) {
    const { storyId: of, userId } = input;
    for (const refused of [
      await service.remove(db, actor, { storyId: of, userId }),
      await service.setCapabilities(db, actor, input),
    ]) {
      assert.equal(refused.kind, 'invalid-input');
    }
  }
  assert.equal(statements.length, 0);
});

// Selected intent without an implementation; each becomes a test when it is built.
test.todo('STY-43 a right that was taken away and given back is not the same');
test.todo(
  'STY-70 a member change for an account id with NUL or half a character is invalid input',
);
