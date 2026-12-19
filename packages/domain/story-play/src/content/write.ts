import { randomUUID } from 'node:crypto';
import {
  acceptDelta,
  deltaAllowed,
  digestOf,
  encodeDelta,
  encodeFull,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyText } from '../db/tables/text.js';

/** A text encoded before the transaction, so no codec work runs under a lock. */
export interface PreparedText {
  readonly text: string;
  readonly digest: string;
  readonly byteLength: number;
  /** The earlier version this text is a delta against, with its delta frame. */
  readonly base?: {
    readonly id: string;
    readonly digest: string;
    readonly delta: Frame;
  };
  /** The full frame, prepared when there is no delta or it is not clearly small. */
  readonly full?: Frame;
}

/**
 * Encodes `text` outside any transaction. With `base` (the stored version it was edited
 * from, its id and text) a delta is prepared; the transaction decides whether to keep it.
 * Throws `RangeError` for text that is not well-formed or is over the text limit.
 */
export async function prepareText(
  text: string,
  base?: { readonly id: string; readonly text: string },
): Promise<PreparedText> {
  const digest = digestOf(text);
  const byteLength = Buffer.byteLength(text, 'utf8');
  const baseDigest = base === undefined ? undefined : digestOf(base.text);
  if (base === undefined || baseDigest === undefined || baseDigest === digest) {
    return { text, digest, byteLength, full: await encodeFull(text) };
  }
  const delta = await encodeDelta(text, base.text);
  return {
    text,
    digest,
    byteLength,
    base: { id: base.id, digest: baseDigest, delta },
    // A delta under a quarter of the text needs no comparison with the full frame.
    ...(delta.payload.length * 4 >= byteLength
      ? { full: await encodeFull(text) }
      : {}),
  };
}

interface BaseRow extends Record<string, unknown> {
  readonly digest: string;
  readonly depth: number;
  readonly chain_bytes: number;
  readonly live_dependents: string | number;
}

/** The stored row of a prepared delta's base, locked, with its live dependents; undefined if unusable. */
async function liveBase(tx: Tx, storyId: string, baseId: string) {
  const { rows } = await tx.execute<BaseRow>(sql`
    select digest, depth, chain_bytes,
      (select count(*) from story_text d where d.base_id = b.id and d.erased_at is null) as live_dependents
    from story_text b
    where b.id = ${baseId} and b.story_id = ${storyId} and b.erased_at is null
    for no key update`);
  return rows[0];
}

/**
 * Stores one text of the story and returns its content id. A prepared delta is kept only
 * when its base is still live and the chain policy admits and accepts it; otherwise the
 * full frame is stored, so a write never fails for physical reasons. The caller holds the
 * story's lock (erasure runs under it).
 */
export async function putText(
  tx: Tx,
  storyId: string,
  prepared: PreparedText,
): Promise<string> {
  const delta = prepared.base;
  const base =
    delta === undefined ? undefined : await liveBase(tx, storyId, delta.id);
  const id = randomUUID();
  if (delta !== undefined && base?.digest === delta.digest) {
    const fact = {
      depth: base.depth,
      chainBytes: base.chain_bytes,
      liveDependents: Number(base.live_dependents),
    };
    if (
      deltaAllowed(fact, prepared.byteLength) &&
      acceptDelta(
        fact,
        prepared.byteLength,
        delta.delta.payload.length,
        prepared.full?.payload.length,
      )
    ) {
      await tx.insert(storyText).values({
        id,
        storyId,
        digest: prepared.digest,
        byteLength: prepared.byteLength,
        encoding: delta.delta.encoding,
        baseId: delta.id,
        depth: fact.depth + 1,
        chainBytes: fact.chainBytes + delta.delta.payload.length,
        payload: delta.delta.payload,
      });
      return id;
    }
  }
  const full = prepared.full ?? (await encodeFull(prepared.text));
  await tx.insert(storyText).values({
    id,
    storyId,
    digest: prepared.digest,
    byteLength: prepared.byteLength,
    encoding: full.encoding,
    baseId: null,
    depth: 0,
    chainBytes: 0,
    payload: full.payload,
  });
  return id;
}
