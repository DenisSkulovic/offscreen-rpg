import {
  CorruptContentError,
  decodeChain,
  type ContentEncoding,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { ContentErasedError } from './errors.js';

/** Deepest chain the recursive read follows: a target plus up to 32 bases. */
const MAX_CHAIN_ROWS = 33;
export const textArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::text[]`;

interface ChainRow {
  readonly target: string;
  readonly digest: string;
  readonly baseDigest: string | null;
  readonly frame: Frame | undefined;
  readonly erased: boolean;
  readonly level: number;
}

/** One recursive statement; carries its level, stops at 33 rows, never orders by stored depth. */
async function chainRows(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<ChainRow[]> {
  const { rows } = await tx.execute<{
    target: string;
    digest: string;
    base_digest: string | null;
    encoding: ContentEncoding;
    payload: Buffer | null;
    erased_at: string | null;
    lvl: number;
  }>(sql`
    with recursive c(target, digest, base_digest, encoding, payload, erased_at, lvl) as (
      select k.digest, k.digest, k.base_digest, k.encoding, k.payload, k.erased_at, 0
      from story_play_content k
      where k.story_id = ${storyId} and k.digest = any(${textArray(digests)})
      union all
      select c.target, k.digest, k.base_digest, k.encoding, k.payload, k.erased_at, c.lvl + 1
      from c
      join story_play_content k on k.story_id = ${storyId} and k.digest = c.base_digest
      where c.lvl < ${MAX_CHAIN_ROWS - 1}
    )
    select target, digest, base_digest, encoding, payload, erased_at, lvl
    from c order by target, lvl desc`);
  return rows.map((r) => ({
    target: r.target,
    digest: r.digest,
    baseDigest: r.base_digest,
    frame:
      r.payload === null
        ? undefined
        : { encoding: r.encoding, payload: r.payload },
    erased: r.erased_at !== null,
    level: Number(r.lvl),
  }));
}

/**
 * Decoded text of each digest of the story. An erased target throws `ContentErasedError`;
 * a missing or erased base, an unbounded or malformed chain or a digest mismatch is
 * `CorruptContentError` (fail closed, nothing substituted); admission refusal is
 * `CodecBusyError`.
 */
export async function readContentTexts(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(digests)];
  const texts = new Map<string, string>();
  if (wanted.length === 0) {
    return texts;
  }
  const grouped = new Map<string, ChainRow[]>();
  for (const row of await chainRows(tx, storyId, wanted)) {
    const list = grouped.get(row.target);
    if (list) {
      list.push(row);
    } else {
      grouped.set(row.target, [row]);
    }
  }
  for (const digest of wanted) {
    const chain = grouped.get(digest);
    if (chain === undefined || chain[chain.length - 1]?.digest !== digest) {
      throw new CorruptContentError('content row is missing');
    }
    if (chain[chain.length - 1]!.erased) {
      throw new ContentErasedError(digest);
    }
    if (chain.length > MAX_CHAIN_ROWS) {
      throw new CorruptContentError('chain is too long');
    }
    if (chain[0]!.baseDigest !== null) {
      throw new CorruptContentError('chain does not end in a full frame');
    }
    const frames: Frame[] = [];
    for (const row of chain) {
      if (row.erased || row.frame === undefined) {
        throw new CorruptContentError('chain has an erased base');
      }
      frames.push(row.frame);
    }
    texts.set(digest, await decodeChain(frames, digest));
  }
  return texts;
}

/** As `readContentTexts`, but an erased target is left out: it is gone by design. */
export async function readUnerasedTexts(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<Map<string, string>> {
  try {
    return await readContentTexts(tx, storyId, digests);
  } catch (error) {
    if (!(error instanceof ContentErasedError)) {
      throw error;
    }
    const texts = new Map<string, string>();
    for (const digest of new Set(digests)) {
      try {
        for (const [d, t] of await readContentTexts(tx, storyId, [digest])) {
          texts.set(d, t);
        }
      } catch (inner) {
        if (!(inner instanceof ContentErasedError)) {
          throw inner;
        }
      }
    }
    return texts;
  }
}
