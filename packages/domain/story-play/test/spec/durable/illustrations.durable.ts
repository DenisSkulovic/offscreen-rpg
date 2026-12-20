// Specification: the illustration workflow through the real Workflows, SP-214 to SP-216
// (VERIFICATION.md, Durable). Each case provisions its own generator script.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { ImageGeneratorConfig } from '@offscreen/images';
import { provisionDurable } from '../durable-harness.js';
import {
  ILLUSTRATION_UNIT_PRICE_MICROUSD,
  illustrationGenerator,
  type DurableHarness,
} from '../harness.js';
import { isRefusal, type Result } from '../target.js';

const QUOTE = String(ILLUSTRATION_UNIT_PRICE_MICROUSD);
const SCRIPT_DELAY_MS = 200;

type ScriptedImageScript = Extract<
  ImageGeneratorConfig,
  { kind: 'scripted' }
>['script'];

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

/** Runs one case on its own durable harness (the database roles are cluster-wide, so one at a time). */
async function withCase(
  script: Partial<ScriptedImageScript>,
  body: (c: Awaited<ReturnType<typeof requested>>) => Promise<void>,
): Promise<void> {
  const c = await requested(script);
  try {
    await body(c);
  } finally {
    await c.h.cleanup();
  }
}

/** A durable harness with its own scripted generator, a story at passage 1 and its illustration requested. */
async function requested(script: Partial<ScriptedImageScript> = {}) {
  const generator = illustrationGenerator({
    delayMs: SCRIPT_DELAY_MS,
    ...script,
  });
  const h = await provisionDurable({ illustrations: { generator } });
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  const { illustrationId } = granted(
    await h.play.requestIllustration(owner, {
      storyId,
      passage: 1,
      maximum: QUOTE,
    }),
  );
  const storage = h.internals.config.illustrations?.storage;
  assert.ok(storage !== undefined);
  return { h, generator, owner, storyId, illustrationId, storage };
}

async function operationOf(h: DurableHarness, illustrationId: string) {
  const [row] = await h.rows<{
    closed: boolean;
    outcome: string | null;
    attempt_state: string;
    cost: string | null;
    effect_id: string | null;
    flags: string;
  }>(
    `select o.closed_at is not null as closed, o.outcome, a.state as attempt_state,
            a.cost_usd::text as cost, a.effect_id,
            (select count(*) from usage_flag f where f.attempt_id = a.id and f.resolved_at is null)::text as flags
       from story_illustration i
       join model_image_job j on j.id = i.job_id
       join usage_operation o on o.id = j.operation_id
       join usage_attempt a on a.operation_id = o.id
      where i.id = $1`,
    [illustrationId],
  );
  assert.ok(row !== undefined);
  return row;
}

async function jobOf(h: DurableHarness, illustrationId: string) {
  const [job] = await h.rows<{ id: string }>(
    'select id from model_image_job where subject = $1',
    [illustrationId],
  );
  assert.ok(job !== undefined);
  return job.id;
}

async function stored(
  h: DurableHarness,
  storage: ObjectStorage,
  illustrationId: string,
) {
  try {
    return await storage.get(
      `image-jobs/${await jobOf(h, illustrationId)}`,
      1 << 20,
    );
  } catch {
    return undefined;
  }
}

/** Waits until the erased illustration's job has met the erasure and ended (MEX-43). */
async function awaitDeleted(h: DurableHarness, illustrationId: string) {
  const until = Date.now() + 30_000;
  for (;;) {
    const [job] = await h.rows<{ state: string }>(
      'select state from model_image_job where subject = $1',
      [illustrationId],
    );
    if (job !== undefined && job.state !== 'pending') {
      return;
    }
    assert.ok(Date.now() < until, 'the job did not end in time');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Makes the record look as old as it is when only `leftMs` of the job's time remain (MEX-39). */
async function leaveOnly(
  h: DurableHarness,
  illustrationId: string,
  leftMs: number,
) {
  await h.exec(
    `update model_image_job
        set deadline = now() + make_interval(secs => $2::int)
      where subject = $1`,
    [illustrationId, Math.round(leftMs / 1000)],
  );
}

/** Waits until the job has been sent and accepted, so the deadline can then be brought close. */
async function awaitAccepted(h: DurableHarness, illustrationId: string) {
  const until = Date.now() + 30_000;
  for (;;) {
    const [row] = await h.rows<{ submission: string }>(
      'select submission from model_image_job where subject = $1',
      [illustrationId],
    );
    if (row?.submission === 'accepted') {
      return;
    }
    assert.ok(Date.now() < until, 'the job was not accepted in time');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('SP-214 to SP-216 the illustration workflow', () => {
  it('SP-214 SP-216 a scripted success is stored, shown, settled as charged and closed delivered', async () => {
    await withCase(
      {},
      async ({ h, generator, storyId, illustrationId, storage }) => {
        const noticed = h.notices.length;
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'shown');
        assert.deepEqual(h.notices.slice(noticed), [storyId]);
        assert.equal(done.submission, 'accepted');
        assert.ok(done.objectKey?.startsWith('image-jobs/'));
        assert.equal(done.width, 1024);
        const bytes = await stored(h, storage, illustrationId);
        assert.ok(bytes !== undefined && bytes.byteLength > 0);
        const [row] = await h.rows<{ image_sha256: string; byte_size: string }>(
          'select image_sha256, byte_size::text from model_image_job where subject = $1',
          [illustrationId],
        );
        assert.ok(row !== undefined);
        assert.equal(
          row.image_sha256,
          createHash('sha256').update(bytes).digest('hex'),
        );
        assert.equal(Number(row.byte_size), bytes.byteLength);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(operation.outcome, 'delivered');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.effect_id, done.requestId);
        assert.equal(operation.flags, '0');
        assert.equal(generator.submits, 1);
      },
    );
  });

  it('SP-215 a duplicate workflow start and a rerun submit exactly one job', async () => {
    await withCase({}, async ({ h, generator, illustrationId }) => {
      await Promise.all([
        h.startIllustration(illustrationId),
        h.startIllustration(illustrationId),
      ]);
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      // A closed execution may start again; the record finishes nothing twice.
      await h.startIllustration(illustrationId);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      assert.equal(generator.submits, 1);
      assert.equal((await operationOf(h, illustrationId)).outcome, 'delivered');
    });
  });

  for (const submit of ['lost', 'lost_with_id'] as const) {
    it(`SP-215 a lost submit response (${submit}) is never sent again: the hold stays and the illustration fails`, async () => {
      await withCase({ submit }, async ({ h, generator, illustrationId }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.submission, 'unknown');
        assert.equal(done.failure, 'submission_unknown');
        assert.equal(done.requestId !== null, submit === 'lost_with_id');
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        assert.equal(generator.submits, 1);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.cost, null);
        assert.equal(operation.flags, '1');
        assert.equal(operation.outcome, 'failed');
        assert.equal(
          operation.effect_id,
          submit === 'lost_with_id' ? done.requestId : null,
        );
      });
    });
  }

  it('SP-214 a provider failure with exact zero cost settles as not charged and fails', async () => {
    await withCase(
      { result: 'failure' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'provider_failed');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 an expired result fails with the hold kept and publishes nothing', async () => {
    await withCase(
      { result: 'expired' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'result_expired');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.flags, '1');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 an invalid image fails after settling the charge and publishes nothing', async () => {
    await withCase(
      { image: 'invalid' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'image_invalid');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-216 a flagged image is charged and never stored or shown: the illustration fails image_flagged', async () => {
    await withCase(
      { result: 'flagged' },
      async ({ h, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'image_flagged');
        assert.equal(done.objectKey, null);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'settled');
        assert.equal(Number(operation.cost), 0.04);
        assert.equal(operation.outcome, 'failed');
        assert.equal(await stored(h, storage, illustrationId), undefined);
      },
    );
  });

  it('SP-204 SP-216 SP-218 a story erased before the job finishes stores nothing, closes its operation failed and leaves no record', async () => {
    await withCase(
      { delayMs: 3000 },
      async ({ h, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        const [operation] = await h.rows<{ outcome: string | null }>(
          `select outcome from usage_operation
            where story_id = $1 and purpose = 'story-illustration'`,
          [storyId],
        );
        assert.equal(operation?.outcome, 'failed');
      },
    );
  });

  it('SP-204 SP-218 a job meeting the erasure queues its provider job for disposal, and the recovery pass confirms it and ends the disposal', async () => {
    await withCase(
      { delayMs: 3000 },
      async ({ h, generator, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        const queued = await h.rows<{ request_id: string; mode: string }>(
          'select request_id, route as mode from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
          [illustrationId],
        );
        assert.equal(queued.length, 1);
        assert.equal(queued[0]?.mode, 'scripted');
        await h.runRecovery();
        assert.deepEqual(generator.disposed, [queued[0].request_id]);
        assert.deepEqual(
          await h.rows(
            'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
            [illustrationId],
          ),
          [],
        );
      },
    );
  });

  it('SP-218 a story erased after its image is shown queues the image and job; the recovery pass deletes the image and the disposal', async () => {
    await withCase(
      {},
      async ({ h, generator, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
        assert.ok((await stored(h, storage, illustrationId)) !== undefined);
        await h.eraseWithoutRequest(storyId);
        assert.equal(
          (
            await h.rows(
              'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
              [illustrationId],
            )
          ).length,
          1,
        );
        assert.ok((await stored(h, storage, illustrationId)) !== undefined);
        await h.runRecovery();
        assert.equal(await stored(h, storage, illustrationId), undefined);
        assert.equal(generator.disposed.length, 1);
        assert.deepEqual(
          await h.rows(
            'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
            [illustrationId],
          ),
          [],
        );
      },
    );
  });

  it('SP-218 a provider that is not finished with the job leaves the disposal for a later pass', async () => {
    await withCase(
      { dispose: 'not_finished' },
      async ({ h, generator, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
        await h.eraseWithoutRequest(storyId);
        await h.runRecovery();
        assert.equal(generator.disposed.length, 1);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        assert.equal(
          (
            await h.rows(
              'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
              [illustrationId],
            )
          ).length,
          1,
        );
      },
    );
  });

  it('SP-218 a story erased before the job ends by a provider failure leaves no record', async () => {
    await withCase(
      { delayMs: 2000, result: 'failure' },
      async ({ h, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        const [operation] = await h.rows<{ outcome: string | null }>(
          `select outcome from usage_operation
            where story_id = $1 and purpose = 'story-illustration'`,
          [storyId],
        );
        assert.equal(operation?.outcome, 'failed');
      },
    );
  });

  it('SP-218 MEX-39 a story erased before the job reaches its deadline leaves no record', async () => {
    await withCase(
      { delayMs: 120_000 },
      async ({ h, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 6_000);
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
      },
    );
  });

  it('SP-215 a job left at sending when the workflow restarts is never sent again: the hold stays and the illustration fails', async () => {
    let attempts = 0;
    const base = illustrationGenerator();
    const crashing = {
      ...base,
      submit: () => {
        attempts += 1;
        return Promise.reject(new Error('the worker was lost while sending'));
      },
    };
    const h = await provisionDurable({
      illustrations: { generator: crashing },
    });
    try {
      const owner = await h.participant();
      const { storyId } = await h.startedStory(owner, 1);
      const { illustrationId } = granted(
        await h.play.requestIllustration(owner, {
          storyId,
          passage: 1,
          maximum: QUOTE,
        }),
      );
      await h.startIllustration(illustrationId);
      for (;;) {
        const [row] = await h.rows<{ submission: string }>(
          'select submission from model_image_job where subject = $1',
          [illustrationId],
        );
        if (row?.submission === 'sending') {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.equal(attempts, 1);
      await h.startIllustration(illustrationId);
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.submission, 'unknown');
      assert.equal(done.failure, 'submission_unknown');
      assert.equal(attempts, 1);
      const operation = await operationOf(h, illustrationId);
      assert.equal(operation.attempt_state, 'authorized');
      assert.equal(operation.cost, null);
      assert.equal(operation.flags, '1');
    } finally {
      await h.cleanup();
    }
  });

  it('MEX-39 a completion later than the deadline settles unknown with the request id and publishes nothing', async () => {
    await withCase(
      { delayMs: 120_000 },
      async ({ h, generator, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 3_000);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'deadline');
        assert.ok(done.requestId !== null);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.cost, null);
        assert.equal(operation.flags, '1');
        assert.equal(operation.effect_id, done.requestId);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        // MEX-39: the job is cancelled once at the provider; the hold stays regardless.
        assert.deepEqual(generator.cancelled, [done.requestId]);
      },
    );
  });

  it('MEX-39 a cancellation the provider cannot answer, or that throws, still ends the illustration as deadline with the hold kept', async () => {
    for (const make of [
      (g: ReturnType<typeof illustrationGenerator>) => g,
      (g: ReturnType<typeof illustrationGenerator>) => ({
        ...g,
        cancel: () => Promise.reject(new Error('the provider is down')),
      }),
    ]) {
      const base = illustrationGenerator({
        delayMs: 120_000,
        cancel: 'unavailable',
      });
      const h = await provisionDurable({
        illustrations: { generator: make(base) },
      });
      try {
        const owner = await h.participant();
        const { storyId } = await h.startedStory(owner, 1);
        const { illustrationId } = granted(
          await h.play.requestIllustration(owner, {
            storyId,
            passage: 1,
            maximum: QUOTE,
          }),
        );
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 3_000);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.failure, 'deadline');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.flags, '1');
      } finally {
        await h.cleanup();
      }
    }
  });

  it('MEX-29 a job with less than its send margin left is never sent: the attempt is released and nothing is spent', async () => {
    await withCase({}, async ({ h, illustrationId, generator }) => {
      await leaveOnly(h, illustrationId, 60_000);
      await h.startIllustration(illustrationId);
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.failure, 'deadline');
      assert.equal(done.submission, 'not_sent');
      assert.equal(generator.submits, 0);
      const operation = await operationOf(h, illustrationId);
      assert.equal(operation.attempt_state, 'released');
      assert.equal(operation.cost, null);
    });
  });

  it('SP-214 a requester who lost the play capability before authorization is refused: nothing is spent', async () => {
    const generator = illustrationGenerator();
    const h = await provisionDurable({ illustrations: { generator } });
    try {
      const owner = await h.participant();
      const { storyId } = await h.startedStory(owner, 1);
      const member = await h.addMember(storyId, owner, ['read', 'play']);
      const { illustrationId } = granted(
        await h.play.requestIllustration(member, {
          storyId,
          passage: 1,
          maximum: QUOTE,
        }),
      );
      await h.removeMember(storyId, owner, member);
      await h.startIllustration(illustrationId);
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.failure, 'stopped');
      assert.equal(generator.submits, 0);
      const operation = await operationOf(h, illustrationId);
      assert.equal(operation.attempt_state, 'released');
      assert.equal(operation.cost, null);
      assert.equal(operation.outcome, 'failed');
    } finally {
      await h.cleanup();
    }
  });

  it('SP-221 recovery starts a pending illustration whose start was lost, and a running one is left alone', async () => {
    await withCase({}, async ({ h, generator, illustrationId }) => {
      // The request committed and the host's start was lost: nothing runs the record.
      await h.runRecovery();
      assert.equal((await h.awaitIllustration(illustrationId)).state, 'shown');
      assert.equal(generator.submits, 1);
      // A finished record is no longer pending, so a further pass starts nothing.
      await h.runRecovery();
      assert.equal(generator.submits, 1);
    });
  });

  it('SP-213 reading and choosing work while an illustration is pending', async () => {
    await withCase(
      { delayMs: 4000 },
      async ({ h, owner, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        const view = granted(await h.play.readStory(owner, storyId));
        assert.equal(view.passage?.number, 1);
        const maximum = await h.maximumFor(owner, storyId);
        granted(
          await h.play.choose(owner, {
            storyId,
            passage: 1,
            option: 0,
            maximum,
          }),
        );
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
      },
    );
  });
});
