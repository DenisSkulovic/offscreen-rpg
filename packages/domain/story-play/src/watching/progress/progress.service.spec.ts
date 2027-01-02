// Specification: the open change subscriptions of one process. A notice reaches the subscribers of
// its story who may still read it (SP-180), their number is bounded (SP-198), and how often each is
// told of a change (SP-493).
import { ParticipantService } from '../../story/participant.service.js';
import { openAccounts } from '../../../test/fixtures/open-accounts.js';
import { StorySettingRepository } from '../../story/story-setting.repository.js';
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { storedRows } from '@offscreen/db/testing';
import { createStoryServices } from '@offscreen/stories';
import { StoryAccessService } from '../../story/story-access.service.js';
import type { NoticeSource } from './notice.rules.js';
import { SubscriptionLimitReached } from './progress.errors.js';
import { ProgressService } from './progress.service.js';
import {
  memberRow,
  serverOf,
  storyRow,
  STORY,
  USER,
} from '../../../test/fixtures/illustration-fixtures.js';

type Listener = Parameters<NoticeSource['subscribePattern']>[1];

const ACTOR = { userId: USER };
const TOLD = { done: false, value: { storyId: STORY } };
/** The end of a subscription, with why it ended (CA-65). */
const ended = (why: 'left' | 'refused' | 'unanswered') => ({
  done: true,
  value: why,
});

const { stories, members, captures, receipts } = createStoryServices();

/** Progress whose member row is what `rights.of` says now, and the listener of other processes. */
async function composed() {
  const rights = { of: 'reader' as 'reader' | 'none' | 'unreadable' };
  const { db, statements } = serverOf({ story: [storyRow()] }, [
    {
      statement:
        'from "story_member" where ("story_member"."story_id" = $1 and "story_member"."user_id" = $2)',
      values: [STORY, USER],
      optional: true,
      answer: (statement) => {
        if (rights.of === 'unreadable') {
          return new Error('the database is gone');
        }
        const rows = rights.of === 'reader' ? [memberRow(true)] : [];
        return storedRows(rows)(statement);
      },
    },
  ]);
  const play = new ProgressService(
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
  );
  const listeners: Listener[] = [];
  await play.receiveNotices({
    subscribePattern: (_pattern, listener) => {
      listeners.push(listener);
      return Promise.resolve(() => Promise.resolve());
    },
  });
  const open = async (
    signal = new AbortController().signal,
    stillHeard = () => Promise.resolve(true),
  ) => {
    const opened = await play.subscribe(ACTOR, STORY, signal, stillHeard);
    assert.ok(!('refused' in opened));
    return opened[Symbol.asyncIterator]();
  };
  const notice = () => listeners[0]?.('1', `story:${STORY}:hint`);
  const reconnect = () => listeners[0]?.(undefined, undefined);
  return { play, rights, open, notice, reconnect, statements };
}

it('SP-100 SP-180 a notice and a reconnect reach the open subscriber, two at once as one, until it leaves', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const { open, notice, reconnect } = await composed();
  const abort = new AbortController();
  const notices = await open(abort.signal);
  notice();
  notice();
  assert.deepEqual(await notices.next(), TOLD);
  reconnect();
  const again = notices.next();
  // Within the spread of a gap (SP-494).
  await vi.advanceTimersByTimeAsync(5_000);
  assert.deepEqual(await again, TOLD);
  const waiting = notices.next();
  abort.abort();
  assert.deepEqual(await waiting, ended('left'));
  await notices.return?.();
  assert.deepEqual(await notices.next(), ended('left'));
  const late = await open(abort.signal);
  assert.deepEqual(await late.next(), ended('left'));
});

it('SP-493 a subscriber told of a change is told of the next one a second later', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const { open, notice } = await composed();
  const notices = await open();
  notice();
  await notices.next();
  let told: unknown;
  notice();
  const next = notices.next().then((result) => (told = result));

  await vi.advanceTimersByTimeAsync(999);
  const early = told;
  await vi.advanceTimersByTimeAsync(1);

  assert.equal(early, undefined);
  assert.deepEqual(told, TOLD);
  await next;
});

it('SP-101 SP-180 a subscriber that lost the right to read, or whose right cannot be checked twice, is ended', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  for (const [lost, why] of [
    ['none', 'refused'],
    ['unreadable', 'unanswered'],
  ] as const) {
    const { rights, open, notice } = await composed();
    const notices = await open();
    rights.of = lost;
    notice();
    const next = notices.next();
    await vi.advanceTimersByTimeAsync(15_000);
    assert.deepEqual(await next, ended(why));
  }
});

it('SP-101 a subscriber whose right cannot be checked for ten seconds is told nothing, and then once', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const { rights, open, notice } = await composed();
  const notices = await open();
  rights.of = 'unreadable';
  notice();
  let told: unknown;
  const next = notices.next().then((result) => (told = result));
  await vi.advanceTimersByTimeAsync(10_000);
  rights.of = 'reader';
  notice();
  const during = told;

  await vi.advanceTimersByTimeAsync(5_000);

  assert.equal(during, undefined);
  assert.deepEqual(told, TOLD);
  await next;
});

it('SP-101 a right that cannot be checked at opening subscribes to nothing', async () => {
  const { rights, open } = await composed();
  rights.of = 'unreadable';

  await assert.rejects(open(), /Failed query/);
});

it('SP-101 SP-495 a quiet tick gives a sign of life that names nothing, and ends the subscriber that lost the right', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { rights, open, statements } = await composed();
  const notices = await open();
  const first = notices.next();
  const before = statements.length;

  await vi.advanceTimersByTimeAsync(15_000);
  const asked = statements.length - before;
  assert.deepEqual(await first, { done: false, value: 'alive' });
  rights.of = 'none';
  const next = notices.next();
  await vi.advanceTimersByTimeAsync(15_000);

  assert.equal(asked, 1);
  assert.deepEqual(await next, ended('refused'));
});

it('SP-491 a look at the right to read is one statement and no transaction', async () => {
  const { open, notice, statements } = await composed();
  const notices = await open();
  const before = statements.length;

  notice();
  await notices.next();

  const looked = statements.slice(before).map(({ text }) => text.slice(0, 6));
  assert.deepEqual(looked, ['select']);
});

it.each([
  { says: 'no', condition: () => Promise.resolve(false), why: 'refused' },
  {
    says: 'nothing',
    condition: () => Promise.reject(new Error('unknown')),
    why: 'unanswered',
  },
] as const)(
  'SP-490 a host condition that says $says is asked before the right and ends the subscription',
  async ({ condition, why }) => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const { open, notice, statements } = await composed();
    const notices = await open(undefined, condition);
    const before = statements.length;
    notice();

    const next = notices.next();
    await vi.advanceTimersByTimeAsync(15_000);

    assert.deepEqual(await next, ended(why));
    assert.equal(statements.length, before);
  },
);

it('SP-101 SP-198 who may not read subscribes to nothing, and one reader holds at most two streams of a story', async () => {
  const { play, rights, open } = await composed();
  await open();
  await open();
  await assert.rejects(open(), SubscriptionLimitReached);
  rights.of = 'none';
  assert.deepEqual(
    await play.subscribe(ACTOR, STORY, new AbortController().signal, () =>
      Promise.resolve(true),
    ),
    { refused: 'not_found' },
  );
});

/** A cache that keeps what was subscribed and whether it was released. */
function fakeCache() {
  let listener: Listener | undefined;
  let pattern: string | undefined;
  let released = false;
  const source: NoticeSource = {
    subscribePattern(given, on) {
      pattern = given;
      listener = on;
      return Promise.resolve(() => {
        released = true;
        return Promise.resolve();
      });
    },
  };
  return {
    source,
    publish: (channel: string | undefined) => listener?.('1', channel),
    reconnect: () => listener?.(undefined, undefined),
    pattern: () => pattern,
    released: () => released,
  };
}

/** Progress whose announcements are only counted. */
function told() {
  const progress = new ProgressService(
    new StoryAccessService(
      serverOf({}).db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
  );
  const announced: string[] = [];
  const all = { count: 0 };
  vi.spyOn(progress, 'announce').mockImplementation(
    (id) => void announced.push(id),
  );
  vi.spyOn(progress, 'announceAll').mockImplementation(
    () => void (all.count += 1),
  );
  return { progress, announced, all };
}

it('SP-180 receiveNotices announces the story named by a hint channel', async () => {
  const cache = fakeCache();
  const { progress, announced } = told();
  await progress.receiveNotices(cache.source);
  assert.equal(cache.pattern(), 'story:*:hint');
  cache.publish('story:abc:hint');
  cache.publish('story:other:thing');
  cache.publish(undefined);
  assert.deepEqual(announced, ['abc']);
});

it('SP-180 receiveNotices tells every subscription after a reconnect, since notices may be lost', async () => {
  const cache = fakeCache();
  const { progress, all } = told();
  await progress.receiveNotices(cache.source);
  cache.reconnect();
  assert.equal(all.count, 1);
});

it('SP-180 receiveNotices returns the source release', async () => {
  const cache = fakeCache();
  const stop = await told().progress.receiveNotices(cache.source);
  await stop();
  assert.equal(cache.released(), true);
});

/** Progress where everybody may read every story, and a way to open a stream of it. */
function everybodyReads(perProcess?: number) {
  const access = new StoryAccessService(
    serverOf({}).db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    receipts,
    new StorySettingRepository(),
  );
  vi.spyOn(access, 'mayRead').mockResolvedValue(true);
  const progress = new ProgressService(access, perProcess);
  const subscribe = async (userId: string, storyId: string) => {
    const opened = await progress.subscribe(
      { userId },
      storyId,
      new AbortController().signal,
      () => Promise.resolve(true),
    );
    assert.ok(!('refused' in opened));
    return opened[Symbol.asyncIterator]();
  };
  return { subscribe, progress };
}

it('SP-198 one user holds at most four streams over all their stories, and others still open theirs', async () => {
  const { subscribe } = everybodyReads();
  const first = await subscribe(USER, 'a');
  await subscribe(USER, 'a');
  await subscribe(USER, 'b');
  await subscribe(USER, 'c');
  await assert.rejects(subscribe(USER, 'd'), SubscriptionLimitReached);
  await subscribe('another', 'd');
  await first.return?.();
  await subscribe(USER, 'd');
});

it('SP-198 a process holds the number of streams it was given, and 1,000 when given none', async () => {
  for (const [given, holds] of [
    [undefined, 1000],
    [21, 21],
    [1, 1],
  ] as const) {
    const { subscribe } = everybodyReads(given);
    for (let reader = 0; reader < holds; reader += 1) {
      await subscribe(`u${String(reader)}`, 'a');
    }
    await assert.rejects(subscribe('one more', 'a'), SubscriptionLimitReached);
  }
});

it('SP-494 after a possible gap in notices the subscriptions are told spread over five seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValueOnce(0.999);
  const { subscribe, progress } = everybodyReads();
  const told: number[] = [];
  const opened = [await subscribe(USER, 'a'), await subscribe(USER, 'b')];
  const all = Promise.all(
    opened.map(async (notices, index) => {
      await notices.next();
      told.push(index);
    }),
  );

  progress.announceAll();
  await vi.advanceTimersByTimeAsync(2499);
  const before = [...told];
  await vi.advanceTimersByTimeAsync(1);
  const halfway = [...told];
  await vi.advanceTimersByTimeAsync(2500);
  await all;

  assert.deepEqual([before, halfway, told], [[], [0], [0, 1]]);
});
