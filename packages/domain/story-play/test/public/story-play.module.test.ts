// Specification: Story Play as its host composes it. A notice of another process reaches the
// developer's change stream (SP-180, SP-148), only development has inspection (SP-140), and a read
// that needs no story answers without one: the start offer (SP-200) and an illustration that has no
// valid address (SP-217).
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createStoryPlay } from '../../src/story-play.module.js';
import { InspectionService } from '../../src/watching/inspection/inspection.service.js';
import type { NoticeSource } from '../../src/watching/progress/notice.rules.js';
import { configOver } from '../fixtures/illustration-config.js';

type Listener = Parameters<NoticeSource['subscribePattern']>[1];

const STORY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ACTOR = { userId: 'user-1' };

/** Story Play over a database that answers no statement. */
function composed(deployment: 'development' | 'release' = 'development') {
  const { config } = configOver(scriptedDatabase([]).db, { deployment });
  return { play: createStoryPlay(config), config };
}

it("SP-180, SP-148 another process's notice, and a reconnect, reach the change stream", async () => {
  const { play } = composed();
  const { inspection } = play;
  assert.ok(inspection instanceof InspectionService);
  const told: string[] = [];
  vi.spyOn(inspection, 'announce').mockImplementation(
    (storyId) => void told.push(storyId),
  );
  vi.spyOn(inspection, 'announceAll').mockImplementation(
    () => void told.push('every story'),
  );
  const listeners: Listener[] = [];
  await play.receiveNotices({
    subscribePattern: (_pattern, listener) => {
      listeners.push(listener);
      return Promise.resolve(() => Promise.resolve());
    },
  });
  listeners[0]?.('1', `story:${STORY}:hint`);
  listeners[0]?.(undefined, undefined);
  assert.deepEqual(told, [STORY, 'every story']);
});

it('SP-140 a release has no inspection at all', () => {
  assert.equal(composed('release').play.inspection, null);
});

it('SP-200 the start offer is the cap of an opening, and nothing is read from the database', () => {
  const { play, config } = composed();
  assert.deepEqual(play.reading.readStartOffer('scripted'), {
    maximum: config.policy.opening.scripted.cap,
  });
  assert.deepEqual(play.reading.readStartOffer('dreamed'), {
    refused: 'invalid_request',
  });
});

it('SP-217 an illustration without a valid address is not found', async () => {
  const { play } = composed();
  const address = { storyId: 'not a story', passage: 0 };
  assert.deepEqual(await play.illustrations.readImage(ACTOR, address), {
    refused: 'not_found',
  });
});
