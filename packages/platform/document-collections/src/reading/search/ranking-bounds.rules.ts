import { MAX_STORED_BODY_BYTES } from '../../db/search.table.js';
import { chunkBounds, chunkTexts } from '../../texts/body.rules.js';
import type {
  RankWorkingResult,
  WorkingBody,
  WorkingChunkRow,
} from './search.types.js';

/** The candidates one ranking takes; `incomplete` when a bound left some out. */
export interface RankingPrefix<Candidate> {
  readonly prefix: readonly Candidate[];
  readonly incomplete: boolean;
}

type BodyRefusal = Extract<
  RankWorkingResult,
  { readonly kind: 'invalid_bodies' }
>;

type RefusalReason = BodyRefusal['reason'];

/** Bounds of ranking text outside the index (on demand and working): bodies and UTF-8 bytes. */
export const MAX_WORKING_BODIES = 500;

export const MAX_WORKING_TOTAL_BYTES = 64 * 1024 * 1024;

/** Decode batch of on-demand ranked search: the deadline is checked between batches. */
const DECODE_BATCH_BODIES = 50;

const DECODE_BATCH_BYTES = 8 * 1024 * 1024;

/**
 * The bodies one ranking may decode: the longest prefix of `ordered` within 500 bodies and
 * 64 MiB, judged by stored sizes before anything is decoded. `incomplete` when the bound cut
 * a candidate; fetch one candidate past `MAX_WORKING_BODIES` so a count cut is seen. Pure.
 */
export function rankingPrefix<T extends { readonly byteLength: number }>(
  ordered: readonly T[],
): RankingPrefix<T> {
  const prefix: T[] = [];
  let total = 0;
  for (const candidate of ordered.slice(0, MAX_WORKING_BODIES)) {
    total += candidate.byteLength;
    if (total > MAX_WORKING_TOTAL_BYTES) {
      return { prefix, incomplete: true };
    }
    prefix.push(candidate);
  }
  return { prefix, incomplete: ordered.length > MAX_WORKING_BODIES };
}

/** The ranking prefix in decode batches bounded in bodies and bytes (at least one each). */
export function rankingBatches<T extends { readonly byteLength: number }>(
  prefix: readonly T[],
): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let bytes = 0;
  for (const row of prefix) {
    const full =
      current.length >= DECODE_BATCH_BODIES ||
      (current.length > 0 && bytes + row.byteLength > DECODE_BATCH_BYTES);
    if (full) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row);
    bytes += row.byteLength;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/** Rows `{id, ord, chunk}` for every chunk of every body, and each body's chunks; pure, bounds checked here. */
export function workingChunkRows(bodies: readonly WorkingBody[]):
  | {
      readonly rows: readonly WorkingChunkRow[];
      readonly chunks: Map<string, readonly string[]>;
    }
  | BodyRefusal {
  const oversize = sizeRefusal(bodies);
  if (oversize !== undefined) {
    return refuse(oversize);
  }
  const rows: WorkingChunkRow[] = [];
  const chunked = new Map<string, string[]>();
  for (const body of bodies) {
    if (!body.text.isWellFormed()) {
      return refuse('ill_formed');
    }
    if (body.text.includes('\0')) {
      return refuse('nul');
    }
    const chunks = chunkTexts(body.text, chunkBounds(body.text));
    chunked.set(body.id, chunks);
    chunks.forEach((chunk, ord) => rows.push({ id: body.id, ord, chunk }));
  }
  return { rows, chunks: chunked };
}

/** Every size is checked before any body is split, so refused input costs no splitting. */
function sizeRefusal(
  bodies: readonly WorkingBody[],
): RefusalReason | undefined {
  if (bodies.length > MAX_WORKING_BODIES) {
    return 'too_many';
  }
  const seen = new Set<string>();
  let total = 0;
  for (const body of bodies) {
    if (seen.has(body.id)) {
      return 'duplicate_id';
    }
    seen.add(body.id);
    // Bound on UTF-16 length first so an absurd string is never hashed or split.
    if (body.text.length > MAX_STORED_BODY_BYTES) {
      return 'too_large';
    }
    const bytes = Buffer.byteLength(body.text, 'utf8');
    if (bytes > MAX_STORED_BODY_BYTES) {
      return 'too_large';
    }
    total += bytes;
    if (total > MAX_WORKING_TOTAL_BYTES) {
      return 'total_too_large';
    }
  }
  return undefined;
}

function refuse(reason: RefusalReason): BodyRefusal {
  return {
    kind: 'invalid_bodies',
    reason,
  };
}
