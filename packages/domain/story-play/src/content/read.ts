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

interface ChainRow extends Record<string, unknown> {
  readonly digest: string;
  readonly baseDigest: string | null;
  readonly frame: Frame | undefined;
  readonly erased: boolean;
}

/**
 * One recursive statement; carries its level, stops at 33 rows, never orders by stored depth.
 * Each requested digest maps to its chain, root first and the target last.
 */
async function chainRows(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<Map<string, ChainRow[]>> {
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
  const chains = new Map<string, ChainRow[]>();
  for (const r of rows) {
    const row: ChainRow = {
      digest: r.digest,
      baseDigest: r.base_digest,
      frame:
        r.payload === null
          ? undefined
          : { encoding: r.encoding, payload: r.payload },
      erased: r.erased_at !== null,
    };
    const chain = chains.get(r.target);
    if (chain) {
      chain.push(row);
    } else {
      chains.set(r.target, [row]);
    }
  }
  return chains;
}

/** The frames of a live target's chain, root first. A malformed chain fails closed. */
function chainFrames(chain: readonly ChainRow[]): Frame[] {
  if (chain.length > MAX_CHAIN_ROWS) {
    throw new CorruptContentError('chain is too long');
  }
  if (chain[0]?.baseDigest !== null) {
    throw new CorruptContentError('chain does not end in a full frame');
  }
  return chain.map((row) => {
    if (row.erased || row.frame === undefined) {
      throw new CorruptContentError('chain has an erased base');
    }
    return row.frame;
  });
}

/**
 * Decoded text of each distinct digest, from one recursive statement. An erased target
 * throws `ContentErasedError` or, with `erasedTarget: 'omit'`, is left out of the result;
 * every other failure is the same for both.
 */
async function reconstruct(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
  erasedTarget: 'throw' | 'omit',
): Promise<Map<string, string>> {
  const wanted = [...new Set(digests)];
  const texts = new Map<string, string>();
  if (wanted.length === 0) {
    return texts;
  }
  const chains = await chainRows(tx, storyId, wanted);
  for (const digest of wanted) {
    const chain = chains.get(digest) ?? [];
    const target = chain.at(-1);
    if (target?.digest !== digest) {
      throw new CorruptContentError('content row is missing');
    }
    if (target.erased) {
      if (erasedTarget === 'omit') {
        continue;
      }
      throw new ContentErasedError(digest);
    }
    texts.set(digest, await decodeChain(chainFrames(chain), digest));
  }
  return texts;
}
/**
 * Decoded text of each digest of the story. An erased target throws `ContentErasedError`;
 * a missing or erased base, an unbounded or malformed chain or a digest mismatch is
 * `CorruptContentError` (fail closed, nothing substituted); admission refusal is
 * `CodecBusyError`.
 */
export const readContentTexts = (
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<Map<string, string>> => reconstruct(tx, storyId, digests, 'throw');

/** A digest present in the map after `readContentTexts`, or an internal error. */
export function contentTextOf(
  texts: ReadonlyMap<string, string>,
  digest: string,
): string {
  const text = texts.get(digest);
  if (text === undefined) {
    throw new Error('content digest missing from read');
  }
  return text;
}

/** As `readContentTexts`, but an erased target is left out: it is gone by design. */
export const readUnerasedTexts = (
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<Map<string, string>> => reconstruct(tx, storyId, digests, 'omit');
