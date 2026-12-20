import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import type { PgInsertValue } from 'drizzle-orm/pg-core';
import { drizzleOf } from './drizzle.js';
import {
  acceptDelta,
  deltaAllowed,
  encodeFull,
  type DeltaBase,
  type Frame,
} from '../index.js';
import type { PreparedText } from './prepare.js';
import { scopeErased } from './scope.js';
import { storedText } from './tables.js';

type Row = PgInsertValue<typeof storedText> & { readonly id: string };

export interface PutResult {
  /** The scope is erased: every text was stored already erased and is not a live result. */
  readonly erased: boolean;
  /** The new ids, in input order. */
  readonly ids: string[];
}

/** Stored order is creation order: the digest lookup picks the earliest by `created_at`. */
const createdAt = sql`clock_timestamp()`;

/**
 * The depth, chain bytes and live dependents of the bases, for those that are live texts of the
 * scope. No row lock: the caller's lock serializes every writer and eraser of the scope.
 */
async function liveBases(
  tx: Tx,
  scopeId: string,
  prepared: readonly PreparedText[],
): Promise<Map<string, DeltaBase & { digest: string }>> {
  const ids = [
    ...new Set(prepared.flatMap(({ base }) => (base ? [base.id] : []))),
  ];
  if (ids.length === 0) {
    return new Map();
  }
  const { rows } = await drizzleOf(tx).execute<{
    id: string;
    digest: string;
    depth: number;
    chain_bytes: number;
    live_dependents: string | number;
  }>(sql`
    select b.id, b.digest, b.depth, b.chain_bytes,
      (select count(*) from stored_text d
        where d.scope_id = b.scope_id and d.base_id = b.id and d.erased_at is null) as live_dependents
    from stored_text b
    where b.scope_id = ${scopeId} and b.erased_at is null
      and b.id = any(${sql.param(ids)}::uuid[])`);
  return new Map(
    rows.map((row) => [
      row.id,
      {
        digest: row.digest,
        depth: row.depth,
        chainBytes: row.chain_bytes,
        liveDependents: Number(row.live_dependents),
      },
    ]),
  );
}

/** A tombstone of a text written into an erased scope: no frame, no base. */
function erasedRow(scopeId: string, item: PreparedText): Row {
  const frame = item.full ?? item.base?.delta;
  return {
    id: randomUUID(),
    scopeId,
    digest: item.digest,
    byteLength: item.byteLength,
    encoding: frame?.encoding ?? 'raw',
    baseId: null,
    depth: 0,
    chainBytes: 0,
    payload: null,
    erasedAt: sql`now()`,
    createdAt,
  };
}

/** The prepared delta when its base is live, matches and the policy accepts it; otherwise a full frame. */
async function liveRow(
  scopeId: string,
  item: PreparedText,
  bases: Map<string, DeltaBase & { digest: string }>,
): Promise<Row> {
  const delta = item.base;
  const base = delta && bases.get(delta.id);
  if (
    delta &&
    base?.digest === delta.digest &&
    deltaAllowed(base, item.byteLength) &&
    acceptDelta(
      base,
      item.byteLength,
      delta.delta.payload.length,
      item.full?.payload.length,
    )
  ) {
    bases.set(delta.id, { ...base, liveDependents: base.liveDependents + 1 });
    return rowOf(scopeId, item, delta.delta, {
      baseId: delta.id,
      depth: base.depth + 1,
      chainBytes: base.chainBytes + delta.delta.payload.length,
    });
  }
  const full = item.full ?? (await encodeFull(item.text));
  return rowOf(scopeId, item, full, {
    baseId: null,
    depth: 0,
    chainBytes: 0,
  });
}

function rowOf(
  scopeId: string,
  item: PreparedText,
  frame: Frame,
  chain: { baseId: string | null; depth: number; chainBytes: number },
): Row {
  return {
    id: randomUUID(),
    scopeId,
    digest: item.digest,
    byteLength: item.byteLength,
    encoding: frame.encoding,
    payload: frame.payload,
    createdAt,
    ...chain,
  };
}

/**
 * Stores the prepared texts in the scope, creating it if needed, and returns the new ids in input
 * order. A prepared delta is kept only when its base is a live text of the scope with the prepared
 * digest and the chain policy admits it (counting dependents added earlier in the call); otherwise
 * the full frame is stored, so a write never fails for physical reasons. In an erased scope every
 * text is stored already erased and `erased` is true. The caller holds its lock for the scope.
 */
export async function putTexts(
  tx: Tx,
  scopeId: string,
  prepared: readonly PreparedText[],
): Promise<PutResult> {
  await drizzleOf(tx).execute(
    sql`insert into text_scope (id) values (${scopeId}) on conflict do nothing`,
  );
  const erased = await scopeErased(tx, scopeId);
  const stored: Row[] = [];
  if (erased) {
    stored.push(...prepared.map((item) => erasedRow(scopeId, item)));
  } else {
    const bases = await liveBases(tx, scopeId, prepared);
    for (const item of prepared) {
      stored.push(await liveRow(scopeId, item, bases));
    }
  }
  if (stored.length > 0) {
    await drizzleOf(tx).insert(storedText).values(stored);
  }
  return { erased, ids: stored.map((row) => row.id) };
}
