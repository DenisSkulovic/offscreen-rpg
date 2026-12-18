import { requiredPart } from './required.js';
import {
  CHAIN_POLICY,
  CorruptContentError,
  acceptDelta,
  decodeChain,
  decodeFrom,
  digestOf,
  deltaAllowed,
  encodeDelta,
  encodeFull,
  type ChainPolicy,
  type ContentEncoding,
  type DeltaBase,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionContent } from '../db/tables.js';

/**
 * Collection content store (STOR-INV-1 §7.1). Rows of `collection_content` are write-once and
 * scope-local: a delta names a base in the same collection, and a stored `depth` / `chain_bytes`
 * is an upper bound that never changes after insert.
 */

/** Deepest chain the recursive read follows: a target plus up to 32 bases (`lvl` 0..32). */
const MAX_CHAIN_ROWS = 33;
const MAX_LEVEL = MAX_CHAIN_ROWS - 1;
/** Decoded-text memo bound per `readTexts` call. */
const MEMO_BYTES = 64 * 1024 * 1024;

const textArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::text[]`;

interface ChainRow {
  readonly target: string;
  readonly digest: string;
  readonly baseDigest: string | null;
  readonly frame: Frame;
  readonly level: number;
}

/** Decoded texts keyed by digest, oldest evicted first once over the byte bound. */
class TextMemo {
  private readonly entries = new Map<string, string>();
  private bytes = 0;

  get(digest: string): string | undefined {
    return this.entries.get(digest);
  }

  set(digest: string, text: string): void {
    if (this.entries.has(digest)) {
      return;
    }
    this.entries.set(digest, text);
    this.bytes += Buffer.byteLength(text);
    for (const [oldest, oldestText] of this.entries) {
      if (this.bytes <= MEMO_BYTES || this.entries.size === 1) {
        break;
      }
      this.entries.delete(oldest);
      this.bytes -= Buffer.byteLength(oldestText);
    }
  }
}

/**
 * Texts already indexed for search (derived rows; no decoding needed). A derived text that
 * does not hash to its digest is left out, so it is decoded from its content row instead:
 * the projection is never the authority for returned text (DC-67, DC-76).
 */
async function indexedTexts(
  tx: Tx,
  collectionId: string,
  digests: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await tx.execute<{ digest: string; text: string }>(sql`
    select digest, text from collection_search_text
    where collection_id = ${collectionId} and digest = any(${textArray(digests)})`);
  return new Map(
    rows
      .filter((row) => digestOf(row.text) === row.digest)
      .map((row) => [row.digest, row.text]),
  );
}

/**
 * One recursive statement walks every target's base chain inside the collection. Rows come
 * back grouped by target, deepest base (the chain's root frame) first.
 */
async function chainRows(
  tx: Tx,
  collectionId: string,
  digests: readonly string[],
): Promise<ChainRow[]> {
  const { rows } = await tx.execute<{
    target: string;
    digest: string;
    base_digest: string | null;
    encoding: ContentEncoding;
    payload: Buffer;
    lvl: number;
  }>(sql`
    with recursive c(target, digest, base_digest, encoding, payload, lvl) as (
      select k.digest, k.digest, k.base_digest, k.encoding, k.payload, 0
      from collection_content k
      where k.collection_id = ${collectionId} and k.digest = any(${textArray(digests)})
      union all
      select c.target, k.digest, k.base_digest, k.encoding, k.payload, c.lvl + 1
      from c
      join collection_content k
        on k.collection_id = ${collectionId} and k.digest = c.base_digest
      where c.lvl < ${MAX_LEVEL}
    )
    select target, digest, base_digest, encoding, payload, lvl
    from c order by target, lvl desc`);
  return rows.map((row) => ({
    target: row.target,
    digest: row.digest,
    baseDigest: row.base_digest,
    frame: { encoding: row.encoding, payload: row.payload },
    level: row.lvl,
  }));
}

/** Groups rows per target, root first, and refuses any chain that is not a closed, bounded chain. */
function groupChains(
  rows: readonly ChainRow[],
  targets: readonly string[],
): Map<string, ChainRow[]> {
  const chains = new Map<string, ChainRow[]>();
  for (const row of rows) {
    const chain = chains.get(row.target);
    if (chain) {
      chain.push(row);
    } else {
      chains.set(row.target, [row]);
    }
  }
  for (const target of targets) {
    const chain = chains.get(target);
    if (!chain || chain[chain.length - 1]?.digest !== target) {
      throw new CorruptContentError('content row is missing');
    }
    if (chain.length > MAX_CHAIN_ROWS) {
      throw new CorruptContentError('chain is too long');
    }
    if (chain[0]?.baseDigest !== null) {
      throw new CorruptContentError('chain does not end in a full frame');
    }
  }
  return chains;
}

/**
 * Decodes one chain root first. Every step is digest-verified and memoized, so a later chain
 * that shares an ancestor starts from the deepest memoized text instead of the root frame.
 */
async function decodeTarget(
  chain: readonly ChainRow[],
  memo: TextMemo,
): Promise<string> {
  let from = chain.length - 1;
  let text: string | undefined;
  for (; from >= 0; from -= 1) {
    text = memo.get(requiredPart(chain[from], 'chain row').digest);
    if (text !== undefined) {
      break;
    }
  }
  let next = from + 1;
  if (text === undefined) {
    const root = requiredPart(chain[0], 'chain root');
    text = await decodeChain([root.frame], root.digest);
    memo.set(root.digest, text);
    next = 1;
  }
  for (let i = next; i < chain.length; i += 1) {
    const row = requiredPart(chain[i], 'chain row');
    text = await decodeFrom(text, [row.frame], row.digest);
    memo.set(row.digest, text);
  }
  return text;
}

/**
 * Decoded text of each digest in one collection. Indexed texts are read directly; the rest are
 * rebuilt from their chains. Throws `CorruptContentError` for a missing or malformed chain.
 */
export async function readTexts(
  tx: Tx,
  collectionId: string,
  digests: readonly string[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(digests)];
  if (wanted.length === 0) {
    return new Map();
  }
  const texts = await indexedTexts(tx, collectionId, wanted);
  const misses = wanted.filter((digest) => !texts.has(digest));
  if (misses.length === 0) {
    return texts;
  }

  const chains = groupChains(await chainRows(tx, collectionId, misses), misses);
  // Short chains first: a longer chain then finds its ancestors already in the memo.
  const ordered = [...chains].toSorted(([, a], [, b]) => a.length - b.length);
  const memo = new TextMemo();
  for (const [digest, chain] of ordered) {
    texts.set(digest, await decodeTarget(chain, memo));
  }
  return texts;
}

export interface ContentItem {
  readonly digest: string;
  readonly text: string;
  /** The logical parent's digest in the same collection, when there is one. */
  readonly baseDigest?: string;
}

async function presentDigests(
  tx: Tx,
  collectionId: string,
  digests: readonly string[],
): Promise<Set<string>> {
  const { rows } = await tx.execute<{ digest: string }>(sql`
    select digest from collection_content
    where collection_id = ${collectionId} and digest = any(${textArray(digests)})`);
  return new Set(rows.map((row) => row.digest));
}

/**
 * Reads the base rows' chain metadata and live dependents. No row lock is taken: the caller
 * holds the collection root FOR UPDATE, which serializes every Collections writer, Collections
 * has no erasure, and `game_runtime` has no UPDATE on `collection_content`, which any row lock
 * would require (STOR-INV-1 §7.1 Write). Rows are write-once, so these values are stable here.
 */
async function readBases(
  tx: Tx,
  collectionId: string,
  digests: readonly string[],
): Promise<Map<string, DeltaBase>> {
  if (digests.length === 0) {
    return new Map();
  }
  const { rows } = await tx.execute<{
    digest: string;
    depth: number;
    chain_bytes: number;
  }>(sql`
    select digest, depth, chain_bytes from collection_content
    where collection_id = ${collectionId} and digest = any(${textArray(digests)})`);
  const dependents = await dependentCounts(tx, collectionId, digests);
  return new Map(
    rows.map((row) => [
      row.digest,
      {
        depth: row.depth,
        chainBytes: row.chain_bytes,
        liveDependents: dependents.get(row.digest) ?? 0,
      },
    ]),
  );
}

async function dependentCounts(
  tx: Tx,
  collectionId: string,
  bases: readonly string[],
): Promise<Map<string, number>> {
  const { rows } = await tx.execute<{
    base_digest: string;
    n: string | number;
  }>(sql`
    select base_digest, count(*) as n from collection_content
    where collection_id = ${collectionId} and base_digest = any(${textArray(bases)})
    group by base_digest`);
  return new Map(rows.map((row) => [row.base_digest, Number(row.n)]));
}

interface Chosen {
  readonly frame: Frame;
  readonly baseDigest: string | null;
  readonly depth: number;
  readonly chainBytes: number;
}

/** A delta when the policy allows one and it pays for itself; otherwise a root full frame. */
async function chooseFrame(
  item: ContentItem,
  base: DeltaBase | undefined,
  baseText: string | undefined,
  policy: ChainPolicy,
): Promise<Chosen> {
  const textBytes = Buffer.byteLength(item.text);
  let full: Frame | undefined;
  if (base && baseText !== undefined && deltaAllowed(base, textBytes, policy)) {
    const delta = await encodeDelta(item.text, baseText);
    const deltaBytes = delta.payload.length;
    let accepted = acceptDelta(base, textBytes, deltaBytes, undefined, policy);
    if (!accepted) {
      // Not a clear win: compare with the full frame, which the fallback reuses.
      full = await encodeFull(item.text);
      accepted = acceptDelta(
        base,
        textBytes,
        deltaBytes,
        full.payload.length,
        policy,
      );
    }
    if (accepted) {
      return {
        frame: delta,
        baseDigest: item.baseDigest ?? null,
        depth: base.depth + 1,
        chainBytes: base.chainBytes + deltaBytes,
      };
    }
  }
  return {
    frame: full ?? (await encodeFull(item.text)),
    baseDigest: null,
    depth: 0,
    chainBytes: 0,
  };
}

/**
 * Stores the contents idempotently. The caller holds the collection root FOR UPDATE, which
 * serializes every writer of the collection, so the base metadata and dependents counted
 * here stay fixed until commit (no content row lock; see `readBases`). Rows are inserted in
 * digest order.
 */
export async function writeContents(
  tx: Tx,
  collectionId: string,
  items: readonly ContentItem[],
  policy: ChainPolicy = CHAIN_POLICY,
): Promise<void> {
  const distinct = [
    ...new Map(items.map((item) => [item.digest, item])).values(),
  ];
  if (distinct.length === 0) {
    return;
  }
  const present = await presentDigests(
    tx,
    collectionId,
    distinct.map((i) => i.digest),
  );
  const fresh = distinct
    .filter((item) => !present.has(item.digest))
    .sort((a, b) => {
      if (a.digest === b.digest) {
        return 0;
      }
      return a.digest < b.digest ? -1 : 1;
    });
  if (fresh.length === 0) {
    return;
  }

  const baseDigests = [
    ...new Set(fresh.flatMap((i) => (i.baseDigest ? [i.baseDigest] : []))),
  ].sort();
  const bases = await readBases(tx, collectionId, baseDigests);
  const baseTexts = await readTexts(tx, collectionId, [...bases.keys()]);

  const rows: (typeof collectionContent.$inferInsert)[] = [];
  for (const item of fresh) {
    const base = item.baseDigest ? bases.get(item.baseDigest) : undefined;
    const chosen = await chooseFrame(
      item,
      base,
      item.baseDigest ? baseTexts.get(item.baseDigest) : undefined,
      policy,
    );
    if (chosen.baseDigest && base) {
      // Dependents created by this batch count against the same base.
      bases.set(chosen.baseDigest, {
        ...base,
        liveDependents: base.liveDependents + 1,
      });
    }
    rows.push({
      collectionId,
      digest: item.digest,
      encoding: chosen.frame.encoding,
      baseDigest: chosen.baseDigest,
      depth: chosen.depth,
      chainBytes: chosen.chainBytes,
      byteLength: Buffer.byteLength(item.text),
      payload: chosen.frame.payload,
    });
  }
  await tx.insert(collectionContent).values(rows).onConflictDoNothing();
}
