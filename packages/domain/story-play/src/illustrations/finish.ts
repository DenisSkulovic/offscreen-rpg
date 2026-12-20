// Reading a job's status, then the last Activity: settle its cost, store the image privately and
// attach it to its passage, or fail (SP-214, SP-216). The provider's image URL is used here and
// nowhere else: it never reaches Workflow history or the database.
import { and, eq } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import { maximumObjectBytes } from '@offscreen/object-storage';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import { scopeErased } from '@offscreen/text-versioning/store';
import {
  settleAttempt,
  closeOperation,
  deliverability,
  type Outcome,
} from '@offscreen/usage/composition';
import { createHash } from 'node:crypto';
import { storyIllustration } from '../db/tables/illustrations.js';
import { ILLUSTRATION_SIZE, executionOf, objectKeyOf } from './policy.js';
import {
  announce,
  attemptOf,
  endJob,
  generatorOf,
  inJob,
  unknownOutcome,
  untilOf,
  type IllustrationActivityDeps,
  type IllustrationEnd,
  type IllustrationRow,
  type IllustrationStatus,
} from './job.js';

const STATUS_KIND = {
  completed: 'completed',
  not_found: 'lost',
  queued: 'waiting',
  running: 'waiting',
  unavailable: 'waiting',
} as const;

/** One status read of the job; a read that did not answer is waiting, bounded by the deadline (SP-220). */
export async function statusOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow | undefined,
): Promise<IllustrationStatus> {
  const generator =
    row?.state === 'pending' ? await generatorOf(deps, row) : undefined;
  if (row?.requestId == null || generator === undefined) {
    return { kind: 'lost' };
  }
  if (deps.clock().getTime() >= untilOf(row)) {
    return { kind: 'timeout' };
  }
  const status = await generator.status(row.requestId, {
    signal: Context.current().cancellationSignal,
  });
  return status.kind === 'failed'
    ? { kind: 'failed', charge: status.charge }
    : { kind: STATUS_KIND[status.kind] };
}

const ZERO = /^0*(?:\.0*)?$/u;

/** What the supplier's evidence reports to Usage; a failed job whose exact cost is zero is not charged. */
function outcomeOf(charge: ChargeEvidence, failed: boolean): Outcome {
  if (charge.state === 'unresolved') {
    return { kind: 'unknown', effectId: charge.effectId };
  }
  return failed && ZERO.test(charge.costUsd)
    ? { kind: 'not_charged', effectId: charge.effectId }
    : { kind: 'charged', costUsd: charge.costUsd, effectId: charge.effectId };
}

/** What finishing found out: the cost to report, and either why the illustration fails or how to get the image. */
type Found =
  | { readonly outcome: Outcome; readonly failure: string }
  | {
      readonly outcome: Outcome;
      readonly acquire: () => ReturnType<ImageGenerator['acquire']>;
    };

const unknownOf = (row: IllustrationRow, failure: string): Found => ({
  outcome: unknownOutcome(row.requestId),
  failure,
});

/** The provider's answer to a completed job. */
async function resultOf(
  row: IllustrationRow,
  generator: ImageGenerator | undefined,
  requestId: string,
  signal: AbortSignal,
): Promise<Found> {
  if (generator === undefined) {
    return unknownOf(row, 'no_generator');
  }
  const result = await generator.result(requestId, { signal });
  switch (result.kind) {
    case 'succeeded': {
      const outcome = outcomeOf(result.charge, false);
      return result.flagged
        ? { outcome, failure: 'image_flagged' }
        : {
            outcome,
            acquire: () =>
              generator.acquire(result.image, ILLUSTRATION_SIZE, { signal }),
          };
    }
    case 'invalid':
      return {
        outcome: outcomeOf(result.charge, false),
        failure: 'image_invalid',
      };
    case 'expired':
      return unknownOf(row, 'result_expired');
    case 'unavailable':
      return unknownOf(row, 'result_unavailable');
  }
}

async function find(
  row: IllustrationRow,
  generator: ImageGenerator | undefined,
  end: IllustrationEnd,
  signal: AbortSignal,
): Promise<Found> {
  const { requestId } = row;
  if (requestId === null) {
    return unknownOf(row, 'no_job');
  }
  switch (end.kind) {
    case 'timeout':
      return unknownOf(row, 'deadline');
    case 'lost':
      return unknownOf(row, 'job_lost');
    case 'failed':
      // A failed job reports the charge evidence its status carried.
      return {
        outcome: outcomeOf(end.charge, true),
        failure: 'provider_failed',
      };
    case 'completed':
      return resultOf(row, generator, requestId, signal);
  }
}

/** The image's bytes are stored once; an object already there must be the same bytes (SP-216). */
async function store(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  signal: AbortSignal,
  acquire: () => ReturnType<ImageGenerator['acquire']>,
) {
  const acquired = await acquire();
  if (acquired.kind !== 'acquired') {
    return `image_${acquired.kind}`;
  }
  const { storage } = deps.illustrations;
  const objectKey = objectKeyOf(row.id);
  const put = await storage.putIfAbsent(
    objectKey,
    acquired.bytes,
    acquired.contentType,
    signal,
  );
  if (
    put === 'already-exists' &&
    createHash('sha256')
      .update(await storage.get(objectKey, maximumObjectBytes, signal))
      .digest('hex') !== acquired.sha256
  ) {
    return 'stored_image_differs';
  }
  return {
    objectKey,
    contentType: acquired.contentType,
    width: acquired.width,
    height: acquired.height,
    byteSize: acquired.bytes.byteLength,
    imageSha256: acquired.sha256,
  };
}

/** Publishes under the story's lock: live story, delivery clear in Usage, then `shown` and delivered. */
async function publish(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  stored: Exclude<Awaited<ReturnType<typeof store>>, string>,
): Promise<string | undefined> {
  return inJob(deps, row, 'the publication', async ({ tx, fin }) => {
    if (await scopeErased(tx, row.storyId)) {
      return 'story_erased';
    }
    const ready = await deliverability(tx, fin, {
      operationId: row.operationId,
    });
    if (ready.status !== 'clear') {
      return 'delivery_blocked';
    }
    const shown = await tx
      .update(storyIllustration)
      .set({
        state: 'shown',
        ...stored,
        updatedAt: deps.clock().toISOString(),
      })
      .where(
        and(
          eq(storyIllustration.id, row.id),
          eq(storyIllustration.state, 'pending'),
        ),
      )
      .returning({ id: storyIllustration.id });
    if (shown.length === 0) {
      return 'not_pending';
    }
    const closed = await closeOperation(tx, fin, {
      operationId: row.operationId,
      execution: executionOf(row.id),
      outcome: 'delivered',
    });
    if (closed.status !== 'closed') {
      throw new Error(`the delivered close was refused: ${closed.status}`);
    }
    return undefined;
  });
}

/** Reports the cost to Usage; true only when it is settled. */
function settle(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  outcome: Outcome,
): Promise<boolean> {
  return inJob(deps, row, 'the settlement', async ({ tx, fin }) => {
    const settled = await settleAttempt(tx, fin, {
      attemptId: attemptId,
      outcome: outcome,
    });
    return 'status' in settled && settled.status === 'settled';
  });
}

/** Stores and publishes the image; the reason it could not be, or none. */
async function storeAndPublish(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  signal: AbortSignal,
  acquire: () => ReturnType<ImageGenerator['acquire']>,
): Promise<string | undefined> {
  // A story erased meanwhile stores nothing; the lock in `publish` decides the rest (SP-204).
  if (await scopeErased(deps.db, row.storyId)) {
    return 'story_erased';
  }
  const stored = await store(deps, row, signal, acquire);
  return typeof stored === 'string' ? stored : publish(deps, row, stored);
}

/** SP-220: a submitted job unfinished at its deadline is asked to stop; one attempt, whatever it answers. */
export async function cancelJob(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<void> {
  if (row.requestId !== null) {
    await (
      await generatorOf(deps, row)
    )?.cancel(row.requestId, {
      signal: Context.current().cancellationSignal,
    });
  }
}

/** Settles the job, then stores and publishes the image or fails the illustration. */
export async function finishJob(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  end: IllustrationEnd,
): Promise<void> {
  const { cancellationSignal: signal } = Context.current();
  const attempt = await attemptOf(deps.db, row);
  const found = await find(row, await generatorOf(deps, row), end, signal);
  if ('failure' in found || attempt === undefined) {
    await endJob(deps, row, {
      failure: 'failure' in found ? found.failure : 'no_attempt',
      ...(attempt && { attempt: { id: attempt.attemptId, as: found.outcome } }),
    });
    return;
  }
  const failure = (await settle(deps, row, attempt.attemptId, found.outcome))
    ? await storeAndPublish(deps, row, signal, found.acquire)
    : 'not_settled';
  if (failure === undefined) {
    await announce(deps, row.storyId);
    return;
  }
  // Anything but a published image closes the operation as failed; a settled cost stays settled.
  await endJob(deps, row, { failure });
}
