// Specification: what a person holds in a story now (SP-465). Stories and the closures are stubbed.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { AuthorityDenied } from '@offscreen/stories';
import { ParticipantService } from './participant.service.js';

const actor = { userId: 'user-1' };

/** A member who may read, and may play as `canPlay` says, of an account closed as `closed` says. */
function participant({ canPlay = true, closed = false }) {
  const asked: string[] = [];
  const service = new ParticipantService(
    {
      requireCurrent: (_tx, { capability }) =>
        capability === 'play' && !canPlay
          ? Promise.reject(new AuthorityDenied())
          : Promise.resolve(Object.create(null)),
    },
    {
      isClosed: (_tx, userId) => {
        asked.push(userId);
        return Promise.resolve(closed);
      },
    },
  );
  const held = async () =>
    await scriptedDatabase().db.transaction(async (tx: Tx) => ({
      read: await service.mayRead(tx, actor, 'story-1'),
      play: await service.mayPlay(tx, actor, 'story-1'),
    }));
  return { held, asked };
}

it('SP-465 a member plays only while the account is open, and reads either way', async () => {
  assert.deepEqual(await participant({}).held(), { read: true, play: true });
  const closed = participant({ closed: true });
  assert.deepEqual(await closed.held(), { read: true, play: false });
  assert.deepEqual(closed.asked, ['user-1']);
});

it('SP-465 an open account adds nothing to a membership that may not play', async () => {
  assert.deepEqual(await participant({ canPlay: false }).held(), {
    read: true,
    play: false,
  });
});
