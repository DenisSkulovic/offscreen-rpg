import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { AuthorityDenied } from '@offscreen/stories';
import { CorruptContentError } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import type { Fence } from '../attempts/fence.js';
import { ContentErasedError } from '../../content/errors.js';
import { prepareContent, putContent } from '../../content/write.js';
import { EffectHeldError } from '../../workspace/receipts.js';
import { refusalOf } from '../tools/refusals.js';
import {
  readMaySettle,
  recordEffect,
  type EffectStatus,
  type Invocation,
  type ServedObservation,
} from './records.js';

export interface ReadEffect {
  readonly db: Db;
  readonly storyId: string;
  /** The locking fence of the effect transaction. */
  readonly fence: Fence;
  readonly invocation: Invocation;
  readonly signal: AbortSignal;
}

/** The final result of a read with exactly what it discloses. */
export interface ReadResult<Output> {
  readonly output: Output;
  readonly served: readonly ServedObservation[];
  /** Story Play content digests whose bodies the output was derived from. */
  readonly sources: readonly string[];
}

/** The owning tool's output contract. */
export interface ReadProjection {
  readonly schema: z.ZodType;
  readonly maxBytes: number;
}

const refusalStatus = (error: unknown): EffectStatus | undefined =>
  error instanceof LocalToolRefusal ? error.refusal : refusalOf(error)?.refusal;

/** Shared content scope lock, then the member and attempt fence. */
const fenced = (
  effect: ReadEffect,
  run: (tx: Tx, attemptId: string) => Promise<void>,
): Promise<void> =>
  effect.db.transaction(async (tx) => {
    await lockContentScopeShared(tx, effect.storyId);
    const grant = await effect.fence(tx);
    await run(tx, grant.attemptId);
  });

/** A row with no observations, receipt or result. A final row of the key stands. */
export const recordUnserved = (
  effect: ReadEffect,
  status: EffectStatus,
): Promise<void> =>
  fenced(effect, async (tx, attemptId) => {
    if (!(await readMaySettle(tx, attemptId, effect.invocation))) {
      return;
    }
    await recordEffect(tx, {
      attemptId,
      invocation: effect.invocation,
      status,
    });
  });

/**
 * Records a known refusal, then rethrows it. The fence is checked again: lost authority
 * throws `AuthorityDenied` in place of the refusal and writes nothing. An unknown error
 * (an uncertain commit among them) is rethrown with no second write.
 */
export async function refuseRead(
  effect: ReadEffect,
  error: unknown,
): Promise<never> {
  const status = refusalStatus(error);
  if (status !== undefined) {
    await recordUnserved(effect, status);
  }
  throw error;
}

const ABORTED = new Error('read aborted before settlement');

/** Every source of the result must still exist and be live. */
async function requireLive(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<void> {
  const wanted = [...new Set(digests)];
  if (wanted.length === 0) {
    return;
  }
  const { rows } = await tx.execute<{ digest: string; erased: boolean }>(sql`
    select digest, erased_at is not null as erased from story_play_content
    where story_id = ${storyId} and digest = any(${sql.param(wanted)}::text[])`);
  const erased = new Map(rows.map((r) => [r.digest, r.erased]));
  for (const digest of wanted) {
    if (erased.get(digest) === true) {
      throw new ContentErasedError(digest);
    }
    if (!erased.has(digest)) {
      throw new CorruptContentError('source content row is missing');
    }
  }
}

/**
 * The disclosure boundary of a retrieval: validates the final result, stores its bytes and
 * records one effect row with its digest and observations, all before it is returned. A
 * source erased or missing at settlement refuses the whole result. An aborted call records that
 * nothing was served and returns `aborted`.
 */
export async function settleRead<Output>(
  effect: ReadEffect,
  projection: ReadProjection,
  read: ReadResult<Output>,
  aborted: Output,
): Promise<Output> {
  const live = (): void => {
    if (effect.signal.aborted) {
      throw ABORTED;
    }
  };
  try {
    live();
    const parsed = projection.schema.safeParse(read.output);
    const text = parsed.success ? JSON.stringify(parsed.data) : undefined;
    if (
      !parsed.success ||
      text === undefined ||
      Buffer.byteLength(text) > projection.maxBytes
    ) {
      throw new LocalToolRefusal('failed', 'projection-failed');
    }
    const content = await prepareContent({ text });
    await fenced(effect, async (tx, attemptId) => {
      // A settled or foreign key keeps its result; recovering it belongs to the durable owner.
      if (!(await readMaySettle(tx, attemptId, effect.invocation))) {
        throw new EffectHeldError(effect.invocation.effectKey);
      }
      await requireLive(tx, effect.storyId, read.sources);
      await putContent(
        tx,
        effect.storyId,
        content,
        'application/json',
        'authoritative',
      );
      live();
      await recordEffect(tx, {
        attemptId,
        invocation: effect.invocation,
        status: 'ok',
        resultDigest: content.digest,
        served: read.served,
      });
    });
    // The projection only checks the output; the tool's own value is what it returns.
    return read.output;
  } catch (error) {
    if (error === ABORTED) {
      await recordUnserved(effect, 'recoverable');
      return aborted;
    }
    if (error instanceof AuthorityDenied) {
      throw error;
    }
    return refuseRead(effect, error);
  }
}
