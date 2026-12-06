import { createHash } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { chunkBounds, chunkTexts } from '../bodies.js';
import {
  collectionDocumentVersion,
  documentBody,
  documentSearchChunk,
  MAX_BODY_BYTES,
} from '../db/tables.js';
import {
  editionExists,
  liveAt,
  MAX_PAGE,
  type EditionRef,
} from '../editions/read.js';
import { NOT_AVAILABLE, type Db, type NotAvailable, type Tx } from '../operations.js';
import { extractLines } from './lines.js';

/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
const QUERY_CANCELED = '57014';

export const MAX_QUERY_LENGTH = 1000;
export const MAX_MASKED_DOCUMENTS = 5000;
export const MAX_CURSOR_LENGTH = 4096;
export const DEFAULT_SEARCH_TIMEOUT_MS = 10_000;
/** Bounds of `rankWorkingBodies`: one body is at most the stored-body ceiling. */
export const MAX_WORKING_BODIES = 500;
export const MAX_WORKING_TOTAL_BYTES = 64 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SearchMode = 'content' | 'metadata';

export type InvalidQueryReason =
  | 'empty'
  | 'too-long'
  | 'nul'
  | 'no-positive-terms'
  | 'too-many-masked';

export type InvalidQuery = {
  readonly kind: 'invalid-query';
  readonly reason: InvalidQueryReason;
};
export type InvalidCursor = { readonly kind: 'invalid-cursor' };

export interface SearchItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  /** 1-based line of the first positive term in the best chunk; null for a document lead. */
  readonly line: number | null;
}

export type SearchResult =
  | {
      readonly kind: 'ok';
      readonly items: readonly SearchItem[];
      readonly nextCursor?: string;
      /** Set when the statement timeout stopped the search; never a silent miss. */
      readonly incomplete?: true;
    }
  | NotAvailable
  | InvalidQuery
  | InvalidCursor;

export interface SearchInput {
  readonly query: string;
  readonly mode: SearchMode;
  readonly limit: number;
  readonly cursor?: string | undefined;
  /** Documents excluded before ranking, limits and exposure (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
  /** Runs first in the search's own transaction; a throw refuses the read. */
  readonly authorize: (tx: Tx) => Promise<void>;
  readonly statementTimeoutMs?: number | undefined;
}

// ---------------------------------------------------------------------------
// Query syntax (pure)
// ---------------------------------------------------------------------------

/**
 * Positive terms of a `websearch_to_tsquery` string, in order, for line localization
 * only (PostgreSQL alone interprets the query). A term preceded by `-` at a token start
 * is negated and ignored, `or` is an operator, text inside double quotes counts as
 * positive words (a quoted phrase negated by a leading `-` is ignored whole). An
 * unbalanced quote runs to the end.
 */
export function positiveTerms(query: string): string[] {
  const words = (text: string) => text.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const terms: string[] = [];
  let index = 0;
  while (index < query.length) {
    if (/\s/u.test(query[index] as string)) {
      index += 1;
      continue;
    }
    const negated = query[index] === '-';
    if (negated) index += 1;
    if (query[index] === '"') {
      const close = query.indexOf('"', index + 1);
      const end = close === -1 ? query.length : close;
      if (!negated) terms.push(...words(query.slice(index + 1, end)));
      index = end + 1;
      continue;
    }
    let end = index;
    while (end < query.length && !/\s/u.test(query[end] as string)) end += 1;
    const token = query.slice(index, end);
    if (!negated && token.toLowerCase() !== 'or') terms.push(...words(token));
    index = end;
  }
  return terms;
}

/** Validates a content/metadata query before any SQL. */
export function validateQuery(
  query: string,
  mode: SearchMode,
): InvalidQuery | undefined {
  if (typeof query !== 'string' || query.trim() === '')
    return { kind: 'invalid-query', reason: 'empty' };
  if (query.length > MAX_QUERY_LENGTH)
    return { kind: 'invalid-query', reason: 'too-long' };
  if (query.includes('\0') || !query.isWellFormed())
    return { kind: 'invalid-query', reason: 'nul' };
  if (mode === 'content' && positiveTerms(query).length === 0)
    return { kind: 'invalid-query', reason: 'no-positive-terms' };
  return undefined;
}

/** `LIKE` pattern matching `needle` as a case-sensitive substring (escape char `\`). */
export function likeContains(needle: string): string {
  return `%${needle.replace(/[\\%_]/g, '\\$&')}%`;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------------------
// Cursor (pure)
// ---------------------------------------------------------------------------

export interface CursorKey {
  /** `float4` score as PostgreSQL printed it; present exactly in content mode. */
  readonly score?: string;
  readonly path: string;
  readonly documentId: string;
}

const SCORE_TEXT = /^\d+(\.\d+)?(e[+-]?\d+)?$/i;

/** Binds a cursor to its edition, mode and query so it cannot be replayed elsewhere. */
export function cursorBinding(
  ref: EditionRef,
  mode: SearchMode,
  query: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([ref.collectionId, ref.edition, mode, query]))
    .digest('hex')
    .slice(0, 16);
}

export function encodeCursor(binding: string, key: CursorKey): string {
  const payload: Record<string, string> = {
    h: binding,
    p: key.path,
    d: key.documentId,
  };
  if (key.score !== undefined) payload['s'] = key.score;
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/** Returns the key, or undefined for any malformed, foreign or oversized cursor. */
export function decodeCursor(
  cursor: string,
  binding: string,
  mode: SearchMode,
): CursorKey | undefined {
  if (
    typeof cursor !== 'string' ||
    cursor.length === 0 ||
    cursor.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(cursor)
  )
    return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return undefined;
  const { h, p, d, s, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return undefined;
  if (h !== binding) return undefined;
  if (typeof p !== 'string' || p.length === 0 || p.length > 320) return undefined;
  if (typeof d !== 'string' || !UUID.test(d)) return undefined;
  if (mode === 'content') {
    if (typeof s !== 'string' || !SCORE_TEXT.test(s)) return undefined;
    return { score: s, path: p, documentId: d };
  }
  if (s !== undefined) return undefined;
  return { path: p, documentId: d };
}

// ---------------------------------------------------------------------------
// SQL builders (pure; rendered by tests with PgDialect)
// ---------------------------------------------------------------------------

const cdv = collectionDocumentVersion;

function maskPredicate(masked: ReadonlySet<string>): SQL | undefined {
  if (masked.size === 0) return undefined;
  return sql`${cdv.documentId}::text not in (${sql.join(
    [...masked].map((id) => sql`${id}`),
    sql`, `,
  )})`;
}

function where(parts: (SQL | undefined)[]): SQL {
  return sql.join(
    parts.filter((p): p is SQL => p !== undefined),
    sql` and `,
  );
}

/**
 * One native statement: scope members joined to their chunks by body hash, matched with
 * PostgreSQL's own query parser per chunk, masked documents excluded before ranking,
 * best chunk per document (max `ts_rank`), keyset over (score desc, path C, document id),
 * and only for the returned page the best chunk text and the newlines before it.
 */
export function buildContentStatement(
  ref: EditionRef,
  query: string,
  masked: ReadonlySet<string>,
  after: CursorKey | undefined,
  fetch: number,
): SQL {
  const keyset =
    after === undefined || after.score === undefined
      ? sql`true`
      : sql`(h.score < ${after.score}::float4 or (h.score = ${after.score}::float4 and (h.path collate "C", h.document_id) > (${after.path} collate "C", ${after.documentId}::uuid)))`;
  return sql`
    with q as (select websearch_to_tsquery('simple', ${query}) as tsq),
    h as (
      select distinct on (${cdv.documentId})
        ${cdv.documentId} as document_id, ${cdv.versionId} as version_id,
        ${cdv.path} as path, ${cdv.bodySha256} as body_sha256,
        ${documentSearchChunk.startCp} as start_cp, ${documentSearchChunk.endCp} as end_cp,
        ts_rank(${documentSearchChunk.tsv}, q.tsq) as score
      from ${cdv}
      join ${documentSearchChunk} on ${documentSearchChunk.bodySha256} = ${cdv.bodySha256}
      cross join q
      where ${where([liveAt(ref), maskPredicate(masked)])}
        and ${documentSearchChunk.tsv} @@ q.tsq
      order by ${cdv.documentId}, score desc, ${documentSearchChunk.chunkOrdinal}
    ),
    page as (
      select * from h where ${keyset}
      order by h.score desc, h.path collate "C", h.document_id
      limit ${fetch}
    )
    select page.document_id, page.version_id, page.path, page.score::text as score,
      substr(${documentBody.text}, page.start_cp + 1, page.end_cp - page.start_cp) as chunk_text,
      length(pre.t) - length(replace(pre.t, E'\n', '')) as lines_before
    from page
    join ${documentBody} on ${documentBody.sha256} = page.body_sha256
    cross join lateral (select left(${documentBody.text}, page.start_cp) as t) pre
    order by page.score desc, page.path collate "C", page.document_id`;
}

/** Case-sensitive escaped LIKE over versioned path, title and any label. */
export function buildMetadataStatement(
  ref: EditionRef,
  query: string,
  masked: ReadonlySet<string>,
  after: CursorKey | undefined,
  fetch: number,
): SQL {
  const pattern = likeContains(query);
  const match = sql`(${cdv.path} like ${pattern} escape '\\' or ${cdv.title} like ${pattern} escape '\\' or exists (select 1 from unnest(${cdv.labels}) as label where label like ${pattern} escape '\\'))`;
  const keyset =
    after === undefined
      ? undefined
      : sql`(${cdv.path} collate "C", ${cdv.documentId}) > (${after.path} collate "C", ${after.documentId}::uuid)`;
  return sql`
    select ${cdv.documentId} as document_id, ${cdv.versionId} as version_id, ${cdv.path} as path
    from ${cdv}
    where ${where([liveAt(ref), maskPredicate(masked), match, keyset])}
    order by ${cdv.path} collate "C", ${cdv.documentId}
    limit ${fetch}`;
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

type ContentRow = {
  document_id: string;
  version_id: string;
  path: string;
  score: string;
  chunk_text: string | null;
  lines_before: string | number | null;
}
type MetadataRow = {
  document_id: string;
  version_id: string;
  path: string;
}

const isStatementTimeout = (error: unknown): boolean => {
  for (
    let e = error as { code?: unknown; cause?: unknown } | undefined, depth = 0;
    e && depth < 5;
    depth++
  ) {
    if (e.code === QUERY_CANCELED) return true;
    e = e.cause as typeof e;
  }
  return false;
};

/** Line of the first positive term inside the best chunk, document-relative; else null. */
export function localizeLine(
  query: string,
  chunkText: string | null,
  linesBefore: number,
): number | null {
  const [term] = positiveTerms(query);
  if (term === undefined || chunkText === null) return null;
  const found = extractLines(chunkText, new RegExp(escapeRegExp(term), 'i'), {
    maxCountPerFile: 1,
  }).matches[0];
  return found === undefined ? null : linesBefore + found.line;
}

export async function searchDocuments(
  db: Db,
  scope: EditionRef,
  input: SearchInput,
): Promise<SearchResult> {
  const invalid = validateQuery(input.query, input.mode);
  if (invalid !== undefined) return invalid;
  const masked = input.maskedDocumentIds ?? new Set<string>();
  if (masked.size > MAX_MASKED_DOCUMENTS)
    return { kind: 'invalid-query', reason: 'too-many-masked' };
  const limit = Math.min(Math.max(Math.floor(input.limit) || 1, 1), MAX_PAGE);
  const binding = cursorBinding(scope, input.mode, input.query);
  let after: CursorKey | undefined;
  if (input.cursor !== undefined) {
    after = decodeCursor(input.cursor, binding, input.mode);
    if (after === undefined) return { kind: 'invalid-cursor' };
  }
  const timeoutMs = Math.max(
    1,
    Math.floor(input.statementTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS),
  );

  return db.transaction(async (tx): Promise<SearchResult> => {
    await input.authorize(tx);
    if (!(await editionExists(tx, scope))) return NOT_AVAILABLE;
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(timeoutMs)}, true)`,
    );
    const fetch = limit + 1;
    let items: SearchItem[];
    let keys: CursorKey[];
    try {
      if (input.mode === 'content') {
        // A savepoint: a statement timeout aborts only the statement, so the enclosing
        // transaction still commits and the timeout is reported as `incomplete`.
        const { rows } = await tx.transaction((sp) =>
          sp.execute<ContentRow>(
            buildContentStatement(scope, input.query, masked, after, fetch),
          ),
        );
        items = rows.map((row) => ({
          documentId: row.document_id,
          versionId: row.version_id,
          path: row.path,
          line: localizeLine(input.query, row.chunk_text, Number(row.lines_before ?? 0)),
        }));
        keys = rows.map((row) => ({
          score: row.score,
          path: row.path,
          documentId: row.document_id,
        }));
      } else {
        const { rows } = await tx.transaction((sp) =>
          sp.execute<MetadataRow>(
            buildMetadataStatement(scope, input.query, masked, after, fetch),
          ),
        );
        items = rows.map((row) => ({
          documentId: row.document_id,
          versionId: row.version_id,
          path: row.path,
          line: null,
        }));
        keys = rows.map((row) => ({ path: row.path, documentId: row.document_id }));
      }
    } catch (error) {
      if (isStatementTimeout(error))
        return { kind: 'ok', items: [], incomplete: true };
      throw error;
    }
    const page = items.slice(0, limit);
    const lastKey = keys[limit - 1];
    return items.length > limit && lastKey !== undefined
      ? { kind: 'ok', items: page, nextCursor: encodeCursor(binding, lastKey) }
      : { kind: 'ok', items: page };
  });
}

// ---------------------------------------------------------------------------
// Working-text ranking (Story Play)
// ---------------------------------------------------------------------------

export interface WorkingBody {
  readonly id: string;
  readonly text: string;
}
export interface RankedWorkingBody {
  readonly id: string;
  readonly score: number;
  readonly bestChunk: number;
}
export type RankWorkingResult =
  | { readonly kind: 'ok'; readonly ranked: readonly RankedWorkingBody[] }
  | InvalidQuery
  | {
      readonly kind: 'invalid-bodies';
      readonly reason:
        | 'too-many'
        | 'too-large'
        | 'total-too-large'
        | 'duplicate-id'
        | 'ill-formed'
        | 'nul';
    };

/** Rows `{id, ord, chunk}` for every chunk of every body; pure, bounds checked here. */
export function workingChunkRows(
  bodies: readonly WorkingBody[],
):
  | { rows: { id: string; ord: number; chunk: string }[] }
  | Extract<RankWorkingResult, { kind: 'invalid-bodies' }> {
  if (bodies.length > MAX_WORKING_BODIES)
    return { kind: 'invalid-bodies', reason: 'too-many' };
  const seen = new Set<string>();
  const rows: { id: string; ord: number; chunk: string }[] = [];
  let total = 0;
  for (const body of bodies) {
    if (seen.has(body.id)) return { kind: 'invalid-bodies', reason: 'duplicate-id' };
    seen.add(body.id);
    // Bound on UTF-16 length first so an absurd string is never hashed or split.
    if (body.text.length > MAX_BODY_BYTES)
      return { kind: 'invalid-bodies', reason: 'too-large' };
    const bytes = Buffer.byteLength(body.text, 'utf8');
    if (bytes > MAX_BODY_BYTES) return { kind: 'invalid-bodies', reason: 'too-large' };
    total += bytes;
    if (total > MAX_WORKING_TOTAL_BYTES)
      return { kind: 'invalid-bodies', reason: 'total-too-large' };
    if (!body.text.isWellFormed()) return { kind: 'invalid-bodies', reason: 'ill-formed' };
    if (body.text.includes('\0')) return { kind: 'invalid-bodies', reason: 'nul' };
    const chunks = chunkTexts(body.text, chunkBounds(body.text));
    chunks.forEach((chunk, ord) => rows.push({ id: body.id, ord, chunk }));
  }
  return { rows };
}

/** Same per-chunk expression as `searchDocuments`, over text not in the index. */
export function buildWorkingStatement(
  rows: readonly { id: string; ord: number; chunk: string }[],
  query: string,
): SQL {
  return sql`
    with q as (select websearch_to_tsquery('simple', ${query}) as tsq)
    select distinct on (t.id) t.id, ts_rank(v.vec, q.tsq)::text as score, t.ord as best_chunk
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as t(id text, ord int, chunk text)
    cross join lateral (select to_tsvector('simple', t.chunk) as vec) v
    cross join q
    where v.vec @@ q.tsq
    order by t.id, ts_rank(v.vec, q.tsq) desc, t.ord`;
}

/**
 * Ranks working text (Story Play) with the per-chunk expression of `searchDocuments`;
 * no whole-body vector is built. Runs in the caller's transaction. Callers merge the
 * result with base results under (score desc, path C, document id) before `limit`.
 */
export async function rankWorkingBodies(
  tx: Tx,
  bodies: readonly WorkingBody[],
  query: string,
): Promise<RankWorkingResult> {
  const invalid = validateQuery(query, 'content');
  if (invalid !== undefined) return invalid;
  const prepared = workingChunkRows(bodies);
  if ('kind' in prepared) return prepared;
  if (prepared.rows.length === 0) return { kind: 'ok', ranked: [] };
  const { rows } = await tx.execute<{ id: string; score: string; best_chunk: number }>(
    buildWorkingStatement(prepared.rows, query),
  );
  return {
    kind: 'ok',
    ranked: rows
      .map((row) => ({
        id: row.id,
        score: Number(row.score),
        bestChunk: Number(row.best_chunk),
      }))
      .sort((a, b) =>
        b.score !== a.score ? b.score - a.score : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      ),
  };
}
