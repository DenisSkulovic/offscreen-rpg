// Specification: execution modes, SP-120 to SP-122 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provision,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { type Mode } from '../fixtures/target.js';

function startPrompt(h: Harness, owner: Participant, mode: Mode) {
  return h.play.start(owner, {
    clientKey: randomUUID(),
    mode,
    maximum: h.policy.opening[mode].cap,
    prompt: 'A map with one road.',
  });
}

describe('the release deployment', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'release', modes: ['live', 'scripted'] });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-122 refuses a scripted start as mode_unavailable even when the mode is configured', async () => {
    const owner = await h.participant();
    assert.deepEqual(await startPrompt(h, owner, 'scripted'), {
      refused: 'mode_unavailable',
    });
    assert.deepEqual((await h.storiesOf(owner)).items, []);
    assert.equal(h.started.length, 0);
  });
});
