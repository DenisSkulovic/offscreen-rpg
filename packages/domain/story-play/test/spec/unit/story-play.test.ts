// Specification: Story Play as its host composes it. A notice of another process reaches the
// developer's change stream (SP-180, SP-148), and a read that needs no story answers without one:
// the start offer (SP-200) and an illustration that has no valid address (SP-217).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { NoticeSource } from '../../../src/progress/notices.js';
import { createStoryPlay } from '../../../src/story-play.js';
import { configOver } from './illustration-config.js';

type Listener = Parameters<NoticeSource['subscribePattern']>[1];

const STORY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ACTOR = { userId: 'user-1' };

/** Story Play over a database that answers no statement. */
function composed() {
  const told: string[] = [];
  const { config } = configOver(scriptedDatabase([]).db);
  const play = createStoryPlay({
    ...config,
    changes: {
      announce: (storyId: string) => void told.push(storyId),
      announceAll: () => void told.push('every story'),
      subscribe: () => assert.fail('nothing here reads the stream'),
    },
  });
  return { play, told, config };
}

it("SP-180, SP-148 another process's notice, and a reconnect, reach the change stream", async () => {
  const { play, told } = composed();
  const listeners: Listener[] = [];
  await play.receiveNotices({
    subscribePattern: (_pattern, listener) => {
      listeners.push(listener);
      return Promise.resolve(() => Promise.resolve());
    },
  });
  listeners[0]?.('1', `story:${STORY}:hint`);
  listeners[0]?.(null, null);
  assert.deepEqual(told, [STORY, 'every story']);
});

it('SP-200 the start offer is the cap of an opening, and nothing is read from the database', async () => {
  const { play, config } = composed();
  assert.deepEqual(await play.readStartOffer(ACTOR, 'scripted'), {
    maximum: config.policy.opening.scripted.cap,
  });
  assert.deepEqual(await play.readStartOffer(ACTOR, 'dreamed'), {
    refused: 'invalid_input',
  });
});

it('SP-217 an illustration without a valid address is not found', async () => {
  const { play } = composed();
  const address = { storyId: 'not a story', passage: 0 };
  assert.deepEqual(await play.readIllustration(ACTOR, address), {
    refused: 'not_found',
  });
});
