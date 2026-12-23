// Specification: the open change subscriptions of one process. A notice reaches the subscribers of
// its story who may still read it (SP-180), and their number is bounded (SP-198).
import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { storedRows } from '@offscreen/db/testing';
import type { NoticeSource } from '../../../src/progress/notices.js';
import { SubscriptionLimitReached } from '../../../src/progress/subscribe.js';
import { createStoryPlay } from '../../../src/story-play.js';
import { configOver } from './illustration-config.js';
import {
  memberRow,
  serverOf,
  storyRow,
  STORY,
  USER,
} from './illustration-fixtures.js';

type Listener = Parameters<NoticeSource['subscribePattern']>[1];

const ACTOR = { userId: USER };
const TOLD = { done: false, value: { storyId: STORY } };
const ENDED = { done: true, value: undefined };

/** Story Play whose member row is what `rights.of` says now, and the listener of other processes. */
async function composed() {
  const rights = { of: 'reader' as 'reader' | 'none' | 'unreadable' };
  const { db } = serverOf({ story: [storyRow()] }, [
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
  const play = createStoryPlay(configOver(db).config);
  const listeners: Listener[] = [];
  await play.receiveNotices({
    subscribePattern: (_pattern, listener) => {
      listeners.push(listener);
      return Promise.resolve(() => Promise.resolve());
    },
  });
  const open = async (signal = new AbortController().signal) => {
    const opened = await play.subscribe(ACTOR, STORY, signal);
    assert.ok(!('refused' in opened));
    return opened[Symbol.asyncIterator]();
  };
  const notice = () => listeners[0]?.('1', `story:${STORY}:hint`);
  const reconnect = () => listeners[0]?.(null, null);
  return { play, rights, open, notice, reconnect };
}

it('SP-180 a notice and a reconnect reach the open subscriber, two at once as one, until it leaves', async () => {
  const { open, notice, reconnect } = await composed();
  const abort = new AbortController();
  const notices = await open(abort.signal);
  notice();
  notice();
  assert.deepEqual(await notices.next(), TOLD);
  reconnect();
  assert.deepEqual(await notices.next(), TOLD);
  const waiting = notices.next();
  abort.abort();
  assert.deepEqual(await waiting, ENDED);
  await notices.return?.();
  assert.deepEqual(await notices.next(), ENDED);
  const late = await open(abort.signal);
  assert.deepEqual(await late.next(), ENDED);
});

it('SP-180 a subscriber that lost the right to read, or whose right cannot be checked, is ended', async () => {
  for (const lost of ['none', 'unreadable'] as const) {
    const { rights, open, notice } = await composed();
    const notices = await open();
    rights.of = lost;
    notice();
    assert.deepEqual(await notices.next(), ENDED);
  }
});

it('SP-180 the periodic recheck of rights tells a subscriber nothing', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const { rights, open } = await composed();
    const notices = await open();
    mock.timers.tick(15_000);
    await new Promise((resolve) => setImmediate(resolve));
    rights.of = 'none';
    mock.timers.tick(15_000);
    assert.deepEqual(await notices.next(), ENDED);
  } finally {
    mock.timers.reset();
  }
});

it('SP-198 who may not read subscribes to nothing, and one reader holds at most two streams of a story', async () => {
  const { play, rights, open } = await composed();
  await open();
  await open();
  await assert.rejects(open(), SubscriptionLimitReached);
  rights.of = 'none';
  assert.deepEqual(
    await play.subscribe(ACTOR, STORY, new AbortController().signal),
    { refused: 'not_found' },
  );
});
