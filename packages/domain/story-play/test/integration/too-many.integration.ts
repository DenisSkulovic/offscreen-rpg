// Specification: at most three steps of one account at once (SP-460, SP-461). Accepted and not built,
// so each case is an expected failure.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, it } from 'vitest';
import {
  provision,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';

const RUNNING = { refused: 'steps_running' };

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

const start = (owner: Participant) =>
  h.play.start(owner, {
    clientKey: randomUUID(),
    mode: 'scripted',
    prompt: 'A road with no end.',
  });

/** Three stories of one participant whose setup steps are all still running. */
async function threeRunning(): Promise<Participant> {
  const owner = await h.participant();
  for (let n = 0; n < 3; n += 1) {
    await start(owner);
  }
  return owner;
}

it.fails(
  'SP-460 a fourth step at once is refused as steps_running',
  async () => {
    assert.deepEqual(await start(await threeRunning()), RUNNING);
  },
);

it.fails(
  'SP-461 the start offer is read as refused while three steps are running',
  async () => {
    const owner = await threeRunning();
    assert.deepEqual(await h.play.readStartOffer(owner, 'scripted'), RUNNING);
  },
);

it.fails(
  'SP-461 the start offer is not refused while anything of the allowance is left',
  async () => {
    const owner = await h.participant({ allowance: '1' });
    const offer = await h.play.readStartOffer(owner, 'scripted');
    assert.ok(!('refused' in offer), JSON.stringify(offer));
  },
);
