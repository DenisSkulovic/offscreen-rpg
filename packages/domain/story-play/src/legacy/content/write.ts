import {
  CorruptContentError,
  digestOf,
  encodeDelta,
  encodeFull,
  type ContentEncoding,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPlayContent } from '../db/tables/index.js';
import { ContentErasedError } from './errors.js';
import {
  deltaKept,
  deltaPermitted,
  needsFullForComparison,
  type ContentClass,
  type StoredBase,
} from './policy.js';
import { contentTextOf, readContentTexts, textArray } from './read.js';

export const byDigest = (a: string, b: string) => {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};

/** A text encoded outside any transaction, against the captured base text it was edited from. */
export interface PreparedContent {
  readonly digest: string;
  readonly text: string;
  readonly byteLength: number;
  /** The captured logical parent and its digest-verified delta, when one was prepared. */
  readonly base?: { readonly digest: string; readonly delta: Frame };
  /** The full frame, prepared when the delta is not clearly small. Else encoded in the transaction. */
  readonly full?: Frame;
}

/**
 * Encodes `text` before the transaction. A delta is prepared only against a captured
 * parent whose text the writer holds; whether it is kept is decided under the base lock.
 * Throws `RangeError` for text that is not well-formed or exceeds the cap.
 */
export async function prepareContent(input: {
  readonly text: string;
  readonly base?: { readonly digest: string; readonly text: string };
}): Promise<PreparedContent> {
  const digest = digestOf(input.text);
  const byteLength = Buffer.byteLength(input.text, 'utf8');
  if (input.base === undefined || input.base.digest === digest) {
    return {
      digest,
      text: input.text,
      byteLength,
      full: await encodeFull(input.text),
    };
  }
  const delta = await encodeDelta(input.text, input.base.text);
  return {
    digest,
    text: input.text,
    byteLength,
    base: { digest: input.base.digest, delta },
    ...(needsFullForComparison(delta.payload.length, byteLength)
      ? { full: await encodeFull(input.text) }
      : {}),
  };
}

interface Locked {
  readonly digest: string;
  readonly encoding: ContentEncoding;
  readonly baseDigest: string | null;
  readonly depth: number;
  readonly chainBytes: number;
  readonly class: ContentClass;
  readonly erased: boolean;
}

export async function lockRows(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
  mode: 'no key update' | 'update',
): Promise<Map<string, Locked>> {
  if (digests.length === 0) {
    return new Map();
  }
  const { rows } = await tx.execute<{
    digest: string;
    encoding: ContentEncoding;
    base_digest: string | null;
    depth: number;
    chain_bytes: number;
    class: ContentClass;
    erased_at: string | null;
  }>(sql`
    select digest, encoding, base_digest, depth, chain_bytes, class, erased_at
    from story_play_content
    where story_id = ${storyId} and digest = any(${textArray(digests)})
    order by digest ${sql.raw(mode === 'update' ? 'for update' : 'for no key update')}`);
  return new Map(
    rows.map((r) => [
      r.digest,
      {
        digest: r.digest,
        encoding: r.encoding,
        baseDigest: r.base_digest,
        depth: r.depth,
        chainBytes: r.chain_bytes,
        class: r.class,
        erased: r.erased_at !== null,
      },
    ]),
  );
}

async function liveDependents(
  tx: Tx,
  storyId: string,
  base: string,
): Promise<number> {
  const { rows } = await tx.execute<{ n: string | number }>(sql`
    select count(*) as n from story_play_content
    where story_id = ${storyId} and base_digest = ${base} and erased_at is null`);
  return Number(rows[0]?.n ?? 0);
}

export const storedBase = async (
  tx: Tx,
  storyId: string,
  row: Locked | undefined,
): Promise<StoredBase | undefined> =>
  row === undefined
    ? undefined
    : {
        digest: row.digest,
        live: !row.erased,
        class: row.class,
        depth: row.depth,
        chainBytes: row.chainBytes,
        liveDependents: await liveDependents(tx, storyId, row.digest),
      };

/** The row's stored frame and chain columns: the prepared delta when the locked base still permits and keeps it, else the full frame. */
async function placement(
  prepared: PreparedContent,
  base: StoredBase | undefined,
  rowClass: ContentClass,
) {
  if (
    prepared.base !== undefined &&
    deltaPermitted(base, rowClass, prepared.byteLength)
  ) {
    const deltaBytes = prepared.base.delta.payload.length;
    if (
      deltaKept(
        base,
        prepared.byteLength,
        deltaBytes,
        prepared.full?.payload.length,
      )
    ) {
      return {
        ...prepared.base.delta,
        baseDigest: base.digest,
        depth: base.depth + 1,
        chainBytes: base.chainBytes + deltaBytes,
      };
    }
  }
  return {
    ...(prepared.full ?? (await encodeFull(prepared.text))),
    baseDigest: null,
    depth: 0,
    chainBytes: 0,
  };
}

/**
 * The single insert path of the story content store. The caller holds the shared content
 * scope lock. Locks the captured base and any existing target in one statement, in digest
 * order (`FOR NO KEY UPDATE`), refuses an erased target, re-applies the whole chain policy
 * to the stored values (any failed check inserts the full frame, so capture never fails for
 * physical reasons), inserts upgrade-only, and re-encodes an upgraded delta whose base is
 * optional as a full frame from the text in hand. An existing target that needs no class
 * upgrade is returned as it is.
 */
export async function putContent(
  tx: Tx,
  storyId: string,
  prepared: PreparedContent,
  mediaType: string,
  rowClass: ContentClass,
): Promise<{ readonly digest: string }> {
  const wanted = [prepared.digest, prepared.base?.digest].filter(
    (d): d is string => d !== undefined,
  );
  const locked = await lockRows(
    tx,
    storyId,
    [...new Set(wanted)].sort(byDigest),
    'no key update',
  );
  const target = locked.get(prepared.digest);
  if (target?.erased) {
    throw new ContentErasedError(prepared.digest);
  }
  // Reuse: the stored bytes stand and the class needs no upgrade. An authoritative row
  // never deltas on an optional base, so there is nothing to re-encode.
  if (
    target !== undefined &&
    (rowClass === 'optional' || target.class === 'authoritative')
  ) {
    return { digest: prepared.digest };
  }

  const base =
    prepared.base === undefined
      ? undefined
      : await storedBase(tx, storyId, locked.get(prepared.base.digest));
  const stored = await placement(prepared, base, rowClass);

  await tx
    .insert(storyPlayContent)
    .values({
      storyId,
      digest: prepared.digest,
      mediaType,
      byteLength: prepared.byteLength,
      ...stored,
      class: rowClass,
    })
    .onConflictDoUpdate({
      target: [storyPlayContent.storyId, storyPlayContent.digest],
      set: { class: 'authoritative' },
      // Upgrade-only; payload and erased_at of an existing row are never written here.
      setWhere: sql`excluded.class = 'authoritative' and ${storyPlayContent.class} = 'optional'`,
    });
  if (rowClass === 'authoritative') {
    await reencodeIfOptionalBase(tx, storyId, prepared.digest, prepared.text);
  }
  return { digest: prepared.digest };
}

/**
 * An authoritative row must not delta on an optional base. When it does (an upgraded
 * row), it becomes a full frame in the same transaction, from the text in hand or, when
 * the writer holds none, by decoding the row's own chain under its lock.
 */
async function reencodeIfOptionalBase(
  tx: Tx,
  storyId: string,
  digest: string,
  text: string | undefined,
): Promise<void> {
  const { rows } = await tx.execute<{ base_class: ContentClass | null }>(sql`
    select b.class as base_class
    from story_play_content t
    join story_play_content b on b.story_id = t.story_id and b.digest = t.base_digest
    where t.story_id = ${storyId} and t.digest = ${digest} and t.class = 'authoritative'`);
  if (rows[0]?.base_class !== 'optional') {
    return;
  }
  const body =
    text ??
    contentTextOf(await readContentTexts(tx, storyId, [digest]), digest);
  const full = await encodeFull(body);
  await tx.execute(sql`
    update story_play_content
    set encoding = ${full.encoding}, base_digest = null, depth = 0, chain_bytes = 0,
        payload = ${full.payload}
    where story_id = ${storyId} and digest = ${digest}`);
}

/**
 * An authoritative reference by digest alone upgrades the row (and re-encodes it as a
 * full frame if it is a delta on an optional base). The shared scope lock is held.
 */
export async function referenceContent(
  tx: Tx,
  storyId: string,
  digest: string,
): Promise<void> {
  const [row] = [
    ...(await lockRows(tx, storyId, [digest], 'no key update')).values(),
  ];
  if (row === undefined) {
    throw new CorruptContentError('content row is missing');
  }
  if (row.erased) {
    throw new ContentErasedError(digest);
  }
  await tx.execute(sql`
    update story_play_content set class = 'authoritative'
    where story_id = ${storyId} and digest = ${digest} and class = 'optional'`);
  await reencodeIfOptionalBase(tx, storyId, digest, undefined);
}
