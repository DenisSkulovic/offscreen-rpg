// Specification: admission declares the route allocation (SP-202) and a route_mismatch reservation ends the step
// unsent as a configuration fault (SP-203). Expected failures until the Usage metering consumers are built
// (USG-D02-03). Needs the disposable PostgreSQL of the integration level.
//
// PROVISIONAL, not built: the table `usage_allocation` and its columns (source, provider, item, cap_microusd), the
// harness option `workerRoute` (the route the Worker's model call uses, differing from the API's admission), and the
// end's `reason: 'configuration_fault'`. Construction may adjust names and keeps the asserted outcomes.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { provision, submitting, type Harness } from '../harness.js';
import { isRefusal } from '../target.js';

async function admit(harness: Harness) {
  const owner = await harness.participant();
  const started = await harness.play.start(owner, {
    clientKey: randomUUID(),
    mode: 'scripted',
    maximum: harness.policy.opening.scripted.cap,
    source: { kind: 'prompt', prompt: 'A lighthouse keeper finds a door.' },
    inspect: true,
  });
  assert.ok(!isRefusal(started), 'the start is admitted');
  const attemptId = harness.started.at(-1);
  assert.ok(attemptId !== undefined, 'an attempt was started');
  return attemptId;
}

describe('SP-202 route allocation', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it(
    'SP-202 admission declares one allocation of the route derived from the configuration, with the step cap',
    { todo: 'not built: route allocations (USG-D02-03)' },
    async () => {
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
          cap_microusd: h.policy.opening.scripted.cap,
        },
      ]);
    },
  );
});

// The Worker's route differs from the one the API admitted under. `workerRoute` is a provisional
// harness option, passed through a variable so the file compiles before it exists.
const mismatchedOptions = {
  deployment: 'development',
  workerRoute: { supplier: 'scripted', modelId: 'another/model' },
} as const;

describe('SP-203 a Worker route that differs from admission', () => {
  let h: Harness;
  before(async () => {
    h = await provision(mismatchedOptions);
  });
  after(async () => {
    await h.cleanup();
  });

  it(
    'SP-203 a route_mismatch reservation ends the step unsent as a configuration fault, not a defect',
    {
      todo: 'not built: route allocations; needs a harness option for a differing Worker route (USG-D02-03)',
    },
    async () => {
      const attemptId = await admit(h);
      const storyteller = h.storyteller(submitting({}));
      const end = await h.runAttempt(attemptId, storyteller);
      assert.deepEqual(end, {
        state: 'failed',
        reason: 'configuration_fault',
      });
      assert.deepEqual(storyteller.sends, [], 'nothing was sent');
      const [operation] = await h.rows<{ send_permits: string }>(
        `select count(*)::text as send_permits from usage_attempt u
             join story_attempt a on a.operation_id = u.operation_id
            where a.id = $1 and u.state <> 'released'`,
        [attemptId],
      );
      assert.equal(operation?.send_permits, '0');
    },
  );
});
