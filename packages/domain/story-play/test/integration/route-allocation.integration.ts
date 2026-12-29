// Specification: admission declares the route allocation (SP-202) and a route_mismatch reservation ends the step
// unsent as a configuration fault (SP-202). Needs the disposable PostgreSQL of the integration level. The harness
// option `workerRoute` is the route the Worker's model call uses, differing from the API's admission.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { provision, type Harness } from '../fixtures/harness.js';
import { isRefusal } from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

async function admit(harness: Harness) {
  const owner = await harness.participant();
  const started = await startWithOpening(harness, owner, {
    clientKey: randomUUID(),
    mode: 'scripted',
    maximum: harness.policy.opening.scripted.cap,
    prompt: 'A lighthouse keeper finds a door.',
    inspect: true,
  });
  assert.ok(!isRefusal(started), 'the start is admitted');
  const attemptId = harness.started.at(-1);
  assert.ok(attemptId !== undefined, 'an attempt was started');
  return attemptId;
}

describe('SP-202 route allocation', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-202 admission declares one allocation of the route derived from the configuration, with the step cap', async () => {
    const attemptId = await admit(h);
    const rows = await h.rows<{
      source: string;
      provider: string;
      item: string;
      cap_microusd: string;
    }>(
      `select al.source, al.provider, al.item, al.cap_microusd::text
           from story_attempt a
           join usage_allocation al on al.operation_id = a.operation_id
          where a.id = $1`,
      [attemptId],
    );
    assert.deepEqual(rows, [
      {
        source: 'llm',
        provider: 'scripted',
        item: 'e2e/scripted',
        // The start admitted it, at the setup's cap.
        cap_microusd: h.policy.setup.scripted.cap,
      },
    ]);
  });
});

// The Worker's route differs from the one the API admitted under.
