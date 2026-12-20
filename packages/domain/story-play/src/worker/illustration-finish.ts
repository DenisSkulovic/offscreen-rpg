// The last Activity of an illustration: settle the job's cost, then store the image privately
// and attach it to its passage, or fail (SP-212, SP-214). The provider's image URL is used
// here and nowhere else: it never reaches Workflow history or the database.
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import { maximumObjectBytes } from '@offscreen/object-storage';
import { lockStoryRoot } from '@offscreen/stories';
import {
  closeOperation,
  deliverability,
  financeTransaction,
  type Outcome,
} from '@offscreen/usage/composition';
import { reportOutcome } from '../model-call/settle.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { ILLUSTRATION_SIZE } from '../illustration.js';
import { StoryErased, assertStoryLive } from '../text.js';
import {
  announce,
  attemptOf,
  committed,
  executionOf,
  failIn,
  generatorOf,
  loadRow,
  settleAndFail,
  type IllustrationActivityDeps,
  type IllustrationEnd,
  type IllustrationRow,
} from './illustration-job.js';
import { find, type ProviderImage } from './illustration-result.js';
import type { IllustrationActivities } from './illustrations.js';

/** Reports the cost to Usage, under the story's lock after Usage's; true only when it is settled. */
async function settle(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
  outcome: Outcome,
): Promise<boolean> {
  return committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      const settled = await reportOutcome(tx, fin, attemptId, outcome);
      return 'status' in settled && settled.status === 'settled';
    }),
    'the settlement',
  );
}

interface Stored {
  readonly key: string;
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly sha256: string;
}

/** The image's bytes are stored once; an object already there must be the same bytes (SP-214). */
async function store(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  signal: AbortSignal,
  image: ProviderImage,
): Promise<Stored | string> {
  const generator = await generatorOf(deps, row);
  if (generator === undefined) {
    return 'no_generator';
  }
  const acquired = await generator.acquire(image, ILLUSTRATION_SIZE, {
    signal,
  });
  if (acquired.kind !== 'acquired') {
    return `image_${acquired.kind}`;
  }
  const { storage } = deps.illustrations;
  const key = `illustrations/${row.id}`;
  const put = await storage.putIfAbsent(
    key,
    acquired.bytes,
    acquired.contentType,
    signal,
  );
  if (put === 'already-exists') {
    const existing = await storage.get(key, maximumObjectBytes, signal);
    if (
      createHash('sha256').update(existing).digest('hex') !== acquired.sha256
    ) {
      return 'stored_image_differs';
    }
  }
  return {
    key,
    contentType: acquired.contentType,
    width: acquired.width,
    height: acquired.height,
    byteSize: acquired.bytes.byteLength,
    sha256: acquired.sha256,
  };
}

/** The illustration is shown with the stored image's facts, only while it is pending. */
async function showIn(
  deps: IllustrationActivityDeps,
  tx: Parameters<Parameters<typeof financeTransaction>[1]>[0],
  row: IllustrationRow,
  facts: Stored,
): Promise<boolean> {
  const shown = await tx
    .update(storyIllustration)
    .set({
      state: 'shown',
      objectKey: facts.key,
      contentType: facts.contentType,
      width: facts.width,
      height: facts.height,
      byteSize: facts.byteSize,
      imageSha256: facts.sha256,
      updatedAt: deps.clock().toISOString(),
    })
    .where(
      and(
        eq(storyIllustration.id, row.id),
        eq(storyIllustration.state, 'pending'),
      ),
    )
    .returning({ id: storyIllustration.id });
  return shown.length > 0;
}

/** Publishes under the story's lock: live story, delivery clear in Usage, then `shown` and delivered. */
async function publish(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  facts: Stored,
): Promise<string | undefined> {
  return committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      const run = { tx, fin, deps };
      try {
        await assertStoryLive(tx, row.storyId);
      } catch (error) {
        if (!(error instanceof StoryErased)) {
          throw error;
        }
        await failIn(run, row, 'story_erased');
        return 'story_erased';
      }
      const ready = await deliverability(tx, fin, {
        operationId: row.operationId,
      });
      if (ready.status !== 'clear') {
        await failIn(run, row, 'delivery_blocked');
        return 'delivery_blocked';
      }
      if (!(await showIn(deps, tx, row, facts))) {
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
    }),
    'the publication',
  );
}

/** Stores and publishes the image; the reason it could not be, or none. */
async function storeAndPublish(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  image: ProviderImage,
  signal: AbortSignal,
): Promise<string | undefined> {
  // A story erased meanwhile stores nothing; the lock in `publish` decides the rest (SP-204).
  try {
    await deps.db.transaction((tx) => assertStoryLive(tx, row.storyId));
  } catch (error) {
    if (error instanceof StoryErased) {
      return 'story_erased';
    }
    throw error;
  }
  const stored = await store(deps, row, signal, image);
  return typeof stored === 'string' ? stored : publish(deps, row, stored);
}

async function finish(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  end: IllustrationEnd,
): Promise<void> {
  const { cancellationSignal: signal } = Context.current();
  const attempt = await attemptOf(deps.db, row);
  const found = await find(deps, row, end, signal);
  const attemptId = attempt?.attemptId;
  if (found.kind === 'failed' || attemptId === undefined) {
    const failure = found.kind === 'failed' ? found.why : 'no_attempt';
    await settleAndFail(deps, row, {
      attemptId,
      outcome: found.outcome,
      failure,
    });
    return;
  }
  if (!(await settle(deps, row, attemptId, found.outcome))) {
    await settleAndFail(deps, row, { failure: 'not_settled' });
    return;
  }
  const failure = await storeAndPublish(deps, row, found.image, signal);
  if (failure === undefined) {
    await announce(deps, row.storyId);
  } else {
    // Anything but a published image closes the operation as failed; the cost stays settled.
    await settleAndFail(deps, row, { failure });
  }
}

export function createIllustrationFinish(
  deps: IllustrationActivityDeps,
): Pick<IllustrationActivities, 'illustrationFinish'> {
  return {
    async illustrationFinish({ illustrationId, end }) {
      const row = await loadRow(deps.db, illustrationId);
      if (row?.state === 'pending') {
        await finish(deps, row, end);
      }
    },
  };
}
