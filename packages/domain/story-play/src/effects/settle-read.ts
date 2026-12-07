import { FilesystemError } from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import {
  ContentErasedError,
  prepareContent,
  putContent,
} from '../content/content.js';
import {
  recordEffect,
  type EffectStatus,
  type Invocation,
  type ServedObservation,
} from './effects.js';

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

const refusalStatus = (error: unknown): EffectStatus | undefined => {
  if (error instanceof LocalToolRefusal) return error.refusal;
  if (error instanceof AuthorityDenied) return 'denied';
  if (error instanceof CorruptContentError) return 'failed';
  return error instanceof CodecBusyError ||
    error instanceof ContentErasedError ||
    error instanceof FilesystemError
    ? 'recoverable'
    : undefined;
};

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

/** A row with no observations, receipt or result. */
const recordUnserved = (
  effect: ReadEffect,
  status: EffectStatus,
): Promise<void> =>
  fenced(effect, (tx, attemptId) =>
    recordEffect(tx, { attemptId, invocation: effect.invocation, status }),
  );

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
  if (status !== undefined) await recordUnserved(effect, status);
  throw error;
}

const ABORTED = Symbol('read aborted before settlement');

async function requireLive(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<void> {
  if (digests.length === 0) return;
  const { rows } = await tx.execute<{ digest: string }>(sql`
    select digest from story_play_content
    where story_id = ${storyId} and digest = any(${sql.param([...digests])}::text[])
      and erased_at is not null
    limit 1`);
  if (rows[0] !== undefined) throw new ContentErasedError(rows[0].digest);
}

/**
 * The disclosure boundary of a retrieval: validates the final result, stores its bytes and
 * records one effect row with its digest and observations, all before it is returned. A
 * source erased since the read refuses the whole result. An aborted call records that
 * nothing was served and returns `aborted`.
 */
export async function settleRead<Output>(
  effect: ReadEffect,
  projection: ReadProjection,
  read: ReadResult<Output>,
  aborted: Output,
): Promise<Output> {
  const live = (): void => {
    if (effect.signal.aborted) throw ABORTED;
  };
  try {
    live();
    const parsed = projection.schema.safeParse(read.output);
    const text = parsed.success ? JSON.stringify(parsed.data) : undefined;
    if (
      !parsed.success ||
      text === undefined ||
      Buffer.byteLength(text) > projection.maxBytes
    )
      throw new LocalToolRefusal('failed', 'projection-failed');
    const content = await prepareContent({ text });
    await fenced(effect, async (tx, attemptId) => {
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
    return parsed.data as Output;
  } catch (error) {
    if (error === ABORTED) {
      await recordUnserved(effect, 'recoverable');
      return aborted;
    }
    if (error instanceof AuthorityDenied) throw error;
    return refuseRead(effect, error);
  }
}
