// What the illustration Workflow cases share: each case gets its own durable harness and generator
// script, so the files that use this run side by side.
import assert from 'node:assert/strict';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { ImageGeneratorConfig } from '@offscreen/images';
import { provisionDurable, type TemporalHost } from './durable-harness.js';
import { illustrationGenerator, type DurableHarness } from './harness.js';
import { offerPictures } from './illustration-offers.js';
import { isRefusal, type Result } from './target.js';

export const SCRIPT_DELAY_MS = 200;

export type ScriptedImageScript = Extract<
  ImageGeneratorConfig,
  { kind: 'scripted' }
>['script'];

export function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

/** Runs one case on its own durable harness. */
export async function withCase(
  temporal: TemporalHost,
  script: Partial<ScriptedImageScript>,
  body: (c: Awaited<ReturnType<typeof requested>>) => Promise<void>,
): Promise<void> {
  const c = await requested(temporal, script);
  try {
    await body(c);
  } finally {
    await c.h.cleanup();
  }
}

/** A durable harness with its own scripted generator, a story at passage 1 and its illustration requested. */
export async function requested(
  temporal: TemporalHost,
  script: Partial<ScriptedImageScript> = {},
) {
  const generator = illustrationGenerator({
    delayMs: SCRIPT_DELAY_MS,
    ...script,
  });
  const h = await provisionDurable(temporal, { illustrations: { generator } });
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  await offerPictures(h, storyId);
  const { illustrationId } = granted(
    await h.play.requestPicture(owner, {
      storyId,
      passage: 1,
      offer: 1,
      lastAttempt: null,
    }),
  );
  const storage = h.internals.config.illustrations?.storage;
  assert.ok(storage !== undefined);
  return { h, generator, owner, storyId, illustrationId, storage };
}

/** The operation of an illustration and its image's attempt. */
export async function operationOf(h: DurableHarness, illustrationId: string) {
  const [row] = await h.rows<{
    closed: boolean;
    outcome: string | null;
    attempt_state: string;
    cost: string | null;
    effect_id: string | null;
    basis: string | null;
  }>(
    `select o.closed_at is not null as closed, o.outcome, a.state as attempt_state,
            a.cost_usd::text as cost, a.effect_id,
            a.cost_basis as basis
       from story_illustration i
       join model_image_job j on j.id = i.job_id
       join usage_operation o on o.id = j.operation_id
       join usage_attempt a on a.operation_id = o.id and a.source = 'image'
      where i.id = $1`,
    [illustrationId],
  );
  assert.ok(row !== undefined);
  return row;
}

/** IMJ-33, IMJ-34: a possibly submitted job costs its quote, estimated and final. */
export function assertCostsQuote(
  operation: Awaited<ReturnType<typeof operationOf>>,
): void {
  assert.equal(operation.attempt_state, 'settled');
  assert.equal(Number(operation.cost), 0.04);
  assert.equal(operation.basis, 'estimated');
  assert.equal(operation.effect_id, null);
}

export async function jobOf(h: DurableHarness, illustrationId: string) {
  const [job] = await h.rows<{ id: string }>(
    'select id from model_image_job where subject = $1',
    [illustrationId],
  );
  assert.ok(job !== undefined);
  return job.id;
}

export async function stored(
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

/** Waits until the erased illustration's job has met the erasure and ended (IMJ-46). */
export async function awaitDeleted(h: DurableHarness, illustrationId: string) {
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

/** Brings the job's deadline to now, so that the Workflow's next poll finds it past (IMJ-30). */
export async function endDeadline(h: DurableHarness, illustrationId: string) {
  await h.exec(
    'update model_image_job set deadline = now() where subject = $1',
    [illustrationId],
  );
}

/** Waits until the job has been sent and accepted, so the deadline can then be ended. */
export async function awaitAccepted(h: DurableHarness, illustrationId: string) {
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
