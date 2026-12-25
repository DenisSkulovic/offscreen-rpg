import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Frame } from '../encoding/frame.types.js';
import type {
  ChainRow,
  NewStoredText,
  PreparedText,
  StoredBase,
  StoredBaseRow,
} from './store.types.js';

/** Stored order is creation order: the digest lookup picks the earliest by `created_at`. */
const createdAt = sql`clock_timestamp()`;

/** A tombstone of a text written into an erased scope: no frame, no base. */
export function toErasedRow(
  scopeId: string,
  item: PreparedText,
): NewStoredText {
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

/** The row of a live text under a new id. */
export function toStoredRow(
  scopeId: string,
  item: PreparedText,
  {
    frame,
    ...chain
  }: {
    readonly frame: Frame;
    readonly baseId: string | null;
    readonly depth: number;
    readonly chainBytes: number;
  },
): NewStoredText {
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

export function toBasesById(
  rows: readonly StoredBaseRow[],
): Map<string, StoredBase> {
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

/** Each target id to its chain rows, in the order they came. */
export function toChainsByTarget(
  rows: readonly ChainRow[],
): Map<string, ChainRow[]> {
  const byTarget = new Map<string, ChainRow[]>();
  for (const row of rows) {
    const chain = byTarget.get(row.target);
    if (chain === undefined) {
      byTarget.set(row.target, [row]);
    } else {
      chain.push(row);
    }
  }
  return byTarget;
}
