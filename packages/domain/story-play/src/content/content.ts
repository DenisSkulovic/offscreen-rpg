import {
  CHAIN_POLICY,
  CodecBusyError,
  CorruptContentError,
  decodeChain,
  digestOf,
  encodeDelta,
  encodeFull,
  type ContentEncoding,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { CONTENT_SCOPE_LOCK_CLASS } from '../admission/command.js';
import { storyPlayContent } from '../db/tables.js';
import {
  deltaKept,
  deltaPermitted,
  erasureKeepsBound,
  erasureMayReencode,
  needsFullForComparison,
  type ContentClass,
  type StoredBase,
} from './policy.js';

/** A content row was erased: recoverable `content-erased`, with the digest and no bytes. */
export class ContentErasedError extends Error {
  constructor(readonly digest: string) {
    super(`content ${digest} is erased`);
    this.name = 'ContentErasedError';
  }
}

/** Deepest chain the recursive read follows: a target plus up to 32 bases. */
const MAX_CHAIN_ROWS = 33;
const textArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::text[]`;
const byDigest = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The recoverable result class of a content failure, or undefined for any other error. */
export function contentFailureClass(
  error: unknown,
): 'content-erased' | 'corrupt' | 'busy' | undefined {
  if (error instanceof ContentErasedError) return 'content-erased';
  if (error instanceof CorruptContentError) return 'corrupt';
  if (error instanceof CodecBusyError) return 'busy';
  return undefined;
}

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
  if (input.base === undefined || input.base.digest === digest)
    return {
      digest,
      text: input.text,
      byteLength,
      full: await encodeFull(input.text),
    };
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

async function lockRows(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
  mode: 'no key update' | 'update',
): Promise<Map<string, Locked>> {
  if (digests.length === 0) return new Map();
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
        depth: Number(r.depth),
        chainBytes: Number(r.chain_bytes),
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

const storedBase = async (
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

/**
 * The single insert path of the story content store. The caller holds the shared content
 * scope lock. Locks the captured base and any existing target in one statement, in digest
 * order (`FOR NO KEY UPDATE`), refuses an erased target, re-applies the whole chain policy
 * to the stored values (any failed check inserts the full frame, so capture never fails for
 * physical reasons), inserts upgrade-only, and re-encodes an upgraded delta whose base is
 * optional as a full frame from the text in hand.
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
  if (target?.erased) throw new ContentErasedError(prepared.digest);

  let frame: Frame | undefined;
  let baseDigest: string | null = null;
  let depth = 0;
  let chainBytes = 0;
  if (prepared.base !== undefined) {
    const base = await storedBase(
      tx,
      storyId,
      locked.get(prepared.base.digest),
    );
    if (deltaPermitted(base, rowClass, prepared.byteLength)) {
      const deltaBytes = prepared.base.delta.payload.length;
      if (
        deltaKept(
          base,
          prepared.byteLength,
          deltaBytes,
          prepared.full?.payload.length,
        )
      ) {
        frame = prepared.base.delta;
        baseDigest = base.digest;
        depth = base.depth + 1;
        chainBytes = base.chainBytes + deltaBytes;
      }
    }
  }
  frame ??= prepared.full ?? (await encodeFull(prepared.text));

  await tx
    .insert(storyPlayContent)
    .values({
      storyId,
      digest: prepared.digest,
      mediaType,
      byteLength: prepared.byteLength,
      encoding: frame.encoding,
      baseDigest,
      depth,
      chainBytes,
      payload: frame.payload,
      class: rowClass,
    })
    .onConflictDoUpdate({
      target: [storyPlayContent.storyId, storyPlayContent.digest],
      set: { class: 'authoritative' },
      // Upgrade-only; payload and erased_at of an existing row are never written here.
      setWhere: sql`excluded.class = 'authoritative' and ${storyPlayContent.class} = 'optional'`,
    });
  if (rowClass === 'authoritative')
    await reencodeIfOptionalBase(tx, storyId, prepared.digest, prepared.text);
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
  if (rows[0]?.base_class !== 'optional') return;
  const body =
    text ?? (await readContentTexts(tx, storyId, [digest])).get(digest)!;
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
  if (row === undefined)
    throw new CorruptContentError('content row is missing');
  if (row.erased) throw new ContentErasedError(digest);
  await tx.execute(sql`
    update story_play_content set class = 'authoritative'
    where story_id = ${storyId} and digest = ${digest} and class = 'optional'`);
  await reencodeIfOptionalBase(tx, storyId, digest, undefined);
}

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
  if (wanted.length === 0) return texts;
  const grouped = new Map<string, ChainRow[]>();
  for (const row of await chainRows(tx, storyId, wanted)) {
    const list = grouped.get(row.target);
    if (list) list.push(row);
    else grouped.set(row.target, [row]);
  }
  for (const digest of wanted) {
    const chain = grouped.get(digest);
    if (chain === undefined || chain[chain.length - 1]?.digest !== digest)
      throw new CorruptContentError('content row is missing');
    if (chain[chain.length - 1]!.erased) throw new ContentErasedError(digest);
    if (chain.length > MAX_CHAIN_ROWS)
      throw new CorruptContentError('chain is too long');
    if (chain[0]!.baseDigest !== null)
      throw new CorruptContentError('chain does not end in a full frame');
    const frames: Frame[] = [];
    for (const row of chain) {
      if (row.erased || row.frame === undefined)
        throw new CorruptContentError('chain has an erased base');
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
    if (!(error instanceof ContentErasedError)) throw error;
    const texts = new Map<string, string>();
    for (const digest of new Set(digests)) {
      try {
        for (const [d, t] of await readContentTexts(tx, storyId, [digest]))
          texts.set(d, t);
      } catch (inner) {
        if (!(inner instanceof ContentErasedError)) throw inner;
      }
    }
    return texts;
  }
}

const scopeKey = (storyId: string) =>
  sql`${CONTENT_SCOPE_LOCK_CLASS}::int4, hashtext(${storyId}::text)`;

export type EraseResult =
  | { readonly kind: 'erased'; readonly reencoded: number }
  | { readonly kind: 'already-erased' }
  | { readonly kind: 'absent' };

/**
 * Erases one digest of one story in its own transaction (never inside one that holds
 * domain or content locks). Order: exclusive scope lock; the story's funded and affected
 * attempts (marked `erasure_pending_at` for history deletion), then affected working sets,
 * both in id order; the target's base, the target, then its live direct dependents in
 * digest order (at most K). Each dependent is re-encoded against the base, or as a full
 * frame when the base is erased or absent, at its cap, class-forbidden, or the new chain
 * bytes would exceed the stored value. Invariant I-1: no live row keeps an erased base.
 */
export async function eraseContent(
  db: Db,
  storyId: string,
  digest: string,
): Promise<EraseResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${scopeKey(storyId)})`);

    const { rows: depRows } = await tx.execute<{ digest: string }>(sql`
      select digest from story_play_content
      where story_id = ${storyId} and base_digest = ${digest} and erased_at is null`);
    const affected = [digest, ...depRows.map((r) => r.digest)];
    const { rows: attemptRows } = await tx.execute<{ id: string }>(sql`
      select distinct s.attempt_id as id
      from story_play_working_revision r
      join working_set s on s.id = r.working_set_id
      where r.story_id = ${storyId} and r.content_digest = any(${textArray(affected)})
      order by 1`);
    const attemptIds = attemptRows.map((r) => r.id);
    // The affected attempts, and every funded attempt of the story: any of their Temporal
    // histories may carry the bytes, with or without a working revision (shared contracts §3.3).
    const { rows: lockedAttempts } = await tx.execute<{ id: string }>(sql`
      select a.id from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      where m.story_id = ${storyId}
        and (a.usage_operation_id is not null
          or a.id = any(${sql.param(attemptIds)}::uuid[]))
      order by a.id for no key update of a`);
    if (attemptIds.length > 0) {
      await tx.execute(sql`
        select id from working_set
        where attempt_id = any(${sql.param(attemptIds)}::uuid[]) order by id for no key update`);
    }

    // The exclusive scope lock freezes every chain edge, so the base digest is read plainly
    // and the rows are then locked in the CHANGE order: base, then target.
    const { rows: edge } = await tx.execute<{
      base_digest: string | null;
      erased: boolean;
    }>(sql`
      select base_digest, erased_at is not null as erased from story_play_content
      where story_id = ${storyId} and digest = ${digest}`);
    if (edge[0] === undefined) return { kind: 'absent' } as const;
    if (edge[0].erased) return { kind: 'already-erased' } as const;
    // Ancestor first: the base, then the target, then the dependents.
    const parentRow =
      edge[0].base_digest === null
        ? undefined
        : (
            await lockRows(tx, storyId, [edge[0].base_digest], 'no key update')
          ).get(edge[0].base_digest);
    const targetRow = (await lockRows(tx, storyId, [digest], 'update')).get(
      digest,
    );
    if (targetRow === undefined) return { kind: 'absent' } as const;
    if (targetRow.erased) return { kind: 'already-erased' } as const;
    const dependents = await lockRows(
      tx,
      storyId,
      depRows.map((r) => r.digest).sort(byDigest),
      'update',
    );

    const parentText =
      parentRow !== undefined && !parentRow.erased
        ? (await readContentTexts(tx, storyId, [parentRow.digest])).get(
            parentRow.digest,
          )
        : undefined;
    const dependentTexts = await readContentTexts(tx, storyId, [
      ...dependents.keys(),
    ]);
    const parent = await storedBase(tx, storyId, parentRow);
    // The target stops counting as the parent's live dependent once it is a tombstone.
    let parentCount = parent === undefined ? 0 : parent.liveDependents - 1;
    let reencoded = 0;
    for (const dep of [...dependents.values()].sort((a, b) =>
      byDigest(a.digest, b.digest),
    )) {
      if (dep.erased) continue;
      const text = dependentTexts.get(dep.digest)!;
      const textBytes = Buffer.byteLength(text, 'utf8');
      let frame: Frame | undefined;
      let newBase: string | null = null;
      let depth = 0;
      let chainBytes = 0;
      if (
        parent !== undefined &&
        parentText !== undefined &&
        erasureMayReencode(
          parent,
          {
            class: dep.class,
            depth: dep.depth,
            chainBytes: dep.chainBytes,
            textBytes,
          },
          parentCount,
          CHAIN_POLICY,
        )
      ) {
        const delta = await encodeDelta(text, parentText);
        if (
          erasureKeepsBound(
            parent,
            delta.payload.length,
            dep.chainBytes,
            parent.depth + 1,
            dep.depth,
          )
        ) {
          frame = delta;
          newBase = parent.digest;
          depth = parent.depth + 1;
          chainBytes = parent.chainBytes + delta.payload.length;
          parentCount += 1;
        }
      }
      frame ??= await encodeFull(text);
      await tx.execute(sql`
        update story_play_content
        set encoding = ${frame.encoding}, base_digest = ${newBase}, depth = ${depth},
            chain_bytes = ${chainBytes}, payload = ${frame.payload}
        where story_id = ${storyId} and digest = ${dep.digest}`);
      reencoded += 1;
    }
    await tx.execute(sql`
      update story_play_content
      set payload = null, base_digest = null, erased_at = now()
      where story_id = ${storyId} and digest = ${digest}`);
    if (lockedAttempts.length > 0)
      await tx.execute(sql`
        update story_play_attempt set erasure_pending_at = now()
        where id = any(${sql.param(lockedAttempts.map((r) => r.id))}::uuid[])`);
    return { kind: 'erased', reencoded } as const;
  });
}
