import assert from 'node:assert/strict';
import { scriptedDatabase } from '@offscreen/db/testing';
import { test } from 'vitest';
import { owners, type Options } from '../../test/fixtures/owners.js';
import { RunBudgetState } from '../budget/run-budget.state.js';
import { AccountContentService } from './account-content.service.js';

// The fakes take no database; the service only hands it on.
const { db } = scriptedDatabase();

function contentOf(options: Options = {}) {
  const fakes = owners(options);
  return {
    fakes,
    service: new AccountContentService(
      db,
      fakes.members,
      fakes.storyErasure,
      fakes.collections,
      fakes.ownCollections,
      fakes.profiles,
    ),
  };
}

const unbounded = () => new RunBudgetState(() => 0);

const twoStories = { stories: { ada: ['s1', 's2'] }, sole: ['s2'] };

test('AE-2 AE-3 AE-4 AE-5 stories, shared collections, own ones one at a time, then profiles', async () => {
  const { fakes, service } = contentOf(twoStories);
  assert.deepEqual(await service.erasePrivateContent('ada', unbounded()), {
    kind: 'erased',
  });
  assert.deepEqual(fakes.calls, [
    'list-stories ada',
    'leave-story ada s1',
    'leave-story ada s2',
    'erase-story s2',
    'list-stories ada',
    'leave-collections ada',
    'erase-collections ada 1',
    'erase-profiles ada',
  ]);
});

test('AE-3 the stories are listed until none is left', async () => {
  const { fakes, service } = contentOf();
  const pages = [['s1'], ['s2'], []];
  fakes.members.listStoriesOf = async () =>
    await Promise.resolve(pages.shift() ?? []);
  await service.erasePrivateContent('ada', unbounded());
  assert.deepEqual(
    fakes.calls.filter((call) => call.startsWith('leave-story')),
    ['leave-story ada s1', 'leave-story ada s2'],
  );
});

test('AE-4 collections are asked again until none remain', async () => {
  const { fakes, service } = contentOf();
  const leaving = [true, false];
  const erasing = [true, true, false];
  let left = 0;
  let erased = 0;
  fakes.collections.leaveSharedCollections = async () => {
    left += 1;
    return await Promise.resolve({
      left: 100,
      more: leaving.shift() ?? false,
      onlyMemberOf: 0,
    });
  };
  fakes.ownCollections.eraseOwnCollections = async () => {
    erased += 1;
    return await Promise.resolve({
      kind: 'erased' as const,
      erased: 1,
      more: erasing.shift() ?? false,
    });
  };
  await service.erasePrivateContent('ada', unbounded());
  assert.deepEqual([left, erased], [2, 3]);
});

test('AE-16 a story that stays listed although its step succeeded fails the turn at once', async () => {
  const { fakes, service } = contentOf();
  let listings = 0;
  fakes.members.listStoriesOf = async () => {
    listings += 1;
    return await Promise.resolve(['s1']);
  };
  // The clock never moves: only the guard ends this.
  assert.deepEqual(await service.erasePrivateContent('ada', unbounded()), {
    kind: 'failed',
    step: 'stories',
    failure: 'still_listed',
  });
  assert.equal(listings, 2);
  assert.deepEqual(fakes.calls, ['leave-story ada s1']);
});

for (const [step, owner] of [
  ['shared-collections', 'shared'],
  ['own-collections', 'own'],
] as const) {
  test(`AE-17 ${step}: collections that remain after a call that took none fail the turn`, async () => {
    const { fakes, service } = contentOf();
    let asked = 0;
    if (owner === 'shared') {
      fakes.collections.leaveSharedCollections = async () => {
        asked += 1;
        return await Promise.resolve({ left: 0, more: true, onlyMemberOf: 0 });
      };
    } else {
      fakes.ownCollections.eraseOwnCollections = async () => {
        asked += 1;
        return await Promise.resolve({
          kind: 'erased' as const,
          erased: 0,
          more: true,
        });
      };
    }
    assert.deepEqual(await service.erasePrivateContent('ada', unbounded()), {
      kind: 'failed',
      step,
      failure: 'still_listed',
    });
    assert.equal(asked, 1);
    assert.ok(!fakes.calls.includes('erase-profiles ada'));
  });
}

for (const [about, last] of [
  ['story', 'list-stories ada'],
  ['leaving of collections', 'list-stories ada'],
  ['erasure of a collection', 'leave-collections ada'],
] as const) {
  test(`AE-10 no ${about} is begun when the time is over, and the account is unfinished`, async () => {
    let now = 0;
    const budget = new RunBudgetState(() => now);
    const stories = about === 'story' ? { ada: ['s1'] } : {};
    const { fakes, service } = contentOf({ stories });
    const over = () => {
      now = 10 * 60_000;
    };
    if (about === 'erasure of a collection') {
      const leave = fakes.collections.leaveSharedCollections;
      fakes.collections.leaveSharedCollections = async (...args) => {
        over();
        return await leave(...args);
      };
    } else {
      const list = fakes.members.listStoriesOf;
      fakes.members.listStoriesOf = async (...args) => {
        over();
        return await list(...args);
      };
    }
    assert.deepEqual(await service.erasePrivateContent('ada', budget), {
      kind: 'unfinished',
    });
    assert.equal(fakes.calls.at(-1), last);
  });
}
