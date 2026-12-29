// A started story of the durable cases, and what its command answered.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { DurableHarness, Participant } from './harness.js';
import { isRefusal, type Result } from './target.js';
import { startWithOpening } from './start-opening.js';

export function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

export async function admit(h: DurableHarness, owner: Participant) {
  const started = granted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: 'A tide table written in ink.',
    }),
  );
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined, 'no attempt was started');
  return { storyId: started.storyId, attemptId };
}
