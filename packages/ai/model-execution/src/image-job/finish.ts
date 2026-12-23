// The last Activity: settle the job's cost, store the image privately, and deliver it to the
// consumer or fail the job (MEX-40 to MEX-44).
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { maximumObjectBytes } from '@offscreen/object-storage';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import {
  createUsageServices,
  type AttemptView,
} from '@offscreen/usage/composition';
import { AttemptSettlementService } from '../settling/attempt-settlement.service.js';
import { modelImageJob } from '../db/tables.js';
import { rearmDisposal } from './disposal.js';
import { refusalOf } from './authorize.js';
import { attemptOf, endJob, generatorOf, inJob } from './job.js';
import { executionOf, objectKeyOf } from './policy.js';
import { findOutcome } from './status.js';
import type {
  ImageJobDeps,
  ImageJobEnd,
  ImageJobFailure,
  ImageJobRow,
} from './types.js';

/** What the job's row records of its stored image (MEX-42). */
interface Stored {
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly imageSha256: string;
}

type Acquire = () => ReturnType<ImageGenerator['acquire']>;

/** The image's bytes are stored once; an object already there must be the same bytes (MEX-42). */
async function store(
  deps: ImageJobDeps,
  row: ImageJobRow,
  acquire: Acquire,
  signal: AbortSignal,
): Promise<Stored | ImageJobFailure> {
  const acquired = await acquire();
  if (acquired.kind !== 'acquired') {
    return `image_${acquired.kind}`;
  }
  const { storage } = deps;
  const objectKey = objectKeyOf(row.id);
  const put = await storage.putIfAbsent(
    objectKey,
    acquired.bytes,
    acquired.contentType,
    signal,
  );
  // A job stored after its disposal was queued: the next drain deletes what it stored (MEX-49).
  await rearmDisposal(deps.db, row.id);
  if (
    put === 'already-exists' &&
    createHash('sha256')
      .update(await storage.get(objectKey, maximumObjectBytes, signal))
      .digest('hex') !== acquired.sha256
  ) {
    return 'stored_image_differs';
  }
  return {
    contentType: acquired.contentType,
    width: acquired.width,
    height: acquired.height,
    byteSize: acquired.bytes.byteLength,
    imageSha256: acquired.sha256,
  };
}

/** Delivers under the consumer's lock: it continues, delivery is clear in Usage, then delivered (MEX-43). */
async function deliver(
  deps: ImageJobDeps,
  row: ImageJobRow,
  stored: Stored,
): Promise<ImageJobFailure | undefined> {
  return inJob(deps, row, 'the delivery', async (job) => {
    const refusal = refusalOf(await job.admit());
    if (refusal !== undefined) {
      return refusal;
    }
    const ready = await (
      deps.usage ?? createUsageServices()
    ).operations.deliverability(job.tx, job.fin, {
      operationId: row.operationId,
    });
    if (ready.status !== 'clear') {
      return 'delivery_blocked';
    }
    const delivered = await job.tx
      .update(modelImageJob)
      .set({
        state: 'delivered',
        ...stored,
        updatedAt: deps.clock().toISOString(),
      })
      .where(
        and(eq(modelImageJob.id, row.id), eq(modelImageJob.state, 'pending')),
      )
      .returning({ id: modelImageJob.id });
    if (delivered.length === 0) {
      return 'not_settled';
    }
    const closed = await (
      deps.usage ?? createUsageServices()
    ).operations.closeOperation(job.tx, job.fin, {
      operationId: row.operationId,
      execution: executionOf(row.id),
      outcome: 'delivered',
    });
    if (closed.status !== 'closed') {
      throw new Error(`the delivered close was refused: ${closed.status}`);
    }
    await job.finish({ kind: 'delivered' });
    return undefined;
  });
}

/** Settles what the job cost; true only when Usage took it (MEX-40). */
function settle(
  deps: ImageJobDeps,
  row: ImageJobRow,
  attempt: AttemptView,
  charge: ChargeEvidence | undefined,
): Promise<boolean> {
  return inJob(deps, row, 'the settlement', async ({ tx, fin }) => {
    const usage = deps.usage ?? createUsageServices();
    const settled = await new AttemptSettlementService(usage).settleImageJob(
      tx,
      fin,
      {
        ...attempt,
        charge,
      },
    );
    return settled.status === 'settled';
  });
}

/** Stores and delivers the image; the reason it could not be, or none. */
async function storeAndDeliver(
  deps: ImageJobDeps,
  row: ImageJobRow,
  acquire: Acquire,
  signal: AbortSignal,
): Promise<ImageJobFailure | undefined> {
  // A subject gone or stopped meanwhile stores nothing; the lock in `deliver` decides the rest.
  const refusal = await inJob(deps, row, 'the storage check', async (job) =>
    refusalOf(await job.admit()),
  );
  if (refusal !== undefined) {
    return refusal;
  }
  const stored = await store(deps, row, acquire, signal);
  return typeof stored === 'string' ? stored : deliver(deps, row, stored);
}

/** Settles the job, then stores and delivers the image or fails the job. */
export async function finishJob(
  deps: ImageJobDeps,
  row: ImageJobRow,
  end: ImageJobEnd,
  signal: AbortSignal,
): Promise<void> {
  const attempt = await attemptOf(deps, row);
  const found = await findOutcome(row, generatorOf(deps, row), end, signal);
  if ('failure' in found || attempt === undefined) {
    await endJob(deps, row, {
      failure: 'failure' in found ? found.failure : 'no_attempt',
      ...(attempt && {
        attempt: { of: attempt, as: 'settle', charge: found.charge },
      }),
    });
    return;
  }
  const failure = (await settle(deps, row, attempt, found.charge))
    ? await storeAndDeliver(deps, row, found.acquire, signal)
    : 'not_settled';
  // Anything but a delivered image closes the operation as failed; a settled cost stays settled.
  if (failure !== undefined) {
    await endJob(deps, row, { failure });
  }
}
