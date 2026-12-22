import { errorField } from './error-field.js';
import { createHash } from 'node:crypto';
import { CorruptContentError } from '@offscreen/text-versioning';
import { storedText } from '@offscreen/text-versioning/db';
import { sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { chunkBounds, chunkTexts } from '../bodies.js';
import { readBodies } from '../read-bodies.js';
import {
  collectionDocumentVersion,
  collectionEdition,
  collectionIndexedEdition,
  collectionSearchChunk,
  collectionSearchText,
  MAX_BODY_BYTES,
} from '../db/tables.js';
import {
  editionExists,
  liveAt,
  MAX_PAGE,
  type EditionRef,
} from '../editions/read.js';
import {
  NOT_AVAILABLE,
  retryOnSerializationFailure,
  type NotAvailable,
} from '../operations.js';
import { extractLines } from './lines.js';
import { MAX_MASKED_DOCUMENTS, maskedOut, normalizeMaskedIds } from './mask.js';

/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
const QUERY_CANCELED = '57014';

export const MAX_QUERY_LENGTH = 1000;
export { MAX_MASKED_DOCUMENTS };
export const MAX_CURSOR_LENGTH = 4096;
// Policy of DC-89 (REQUIREMENTS.md). Export it if a caller must size its own deadline against it.
const DEFAULT_SEARCH_TIMEOUT_MS = 10_000;
/** Bounds of ranking text outside the index (on demand and working): bodies and UTF-8 bytes. */
export const MAX_WORKING_BODIES = 500;
export const MAX_WORKING_TOTAL_BYTES = 64 * 1024 * 1024;

/**
 * The bodies one ranking may decode: the longest prefix of `ordered` within 500 bodies and
 * 64 MiB, judged by stored sizes before anything is decoded. `incomplete` when the bound cut
 * a candidate; fetch one candidate past `MAX_WORKING_BODIES` so a count cut is seen. Pure.
 */
export function rankingPrefix<T extends { readonly byteLength: number }>(
  ordered: readonly T[],
): { readonly prefix: T[]; readonly incomplete: boolean } {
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SearchMode = 'content' | 'metadata';

type InvalidQueryReason =
  | 'empty'
  | 'too-long'
  | 'nul'
  | 'no-positive-terms'
  | 'too-many-masked'
  | 'invalid-masked-id';

interface InvalidQuery {
  readonly kind: 'invalid-query';
  readonly reason: InvalidQueryReason;
}
interface InvalidCursor {
  readonly kind: 'invalid-cursor';
}

export interface SearchItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  /** 1-based line of the first positive term in the best chunk; null for a document lead. */
  readonly line: number | null;
  /** Content-mode rank score; absent for metadata mode. Lets Story Play merge working text before `limit`. */
  readonly score?: number;
}

export type SearchResult =
  | {
      readonly kind: 'ok';
      readonly items: readonly SearchItem[];
      readonly nextCursor?: string;
      /**
       * Set when the statement timeout, the wall-clock deadline or the on-demand body bound
       * (500 bodies, 64 MiB) stopped the search; never a silent miss.
       */
      readonly incomplete?: true;
    }
  | NotAvailable
  | InvalidQuery
  | InvalidCursor;

/** What to search for; authority is the caller's (`SearchInput.authorize` or its own transaction). */
export interface SearchRequest {
  readonly query: string;
  readonly mode: SearchMode;
  readonly limit: number;
  readonly cursor?: string | undefined;
  /** Documents excluded before ranking, limits and exposure (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
  readonly statementTimeoutMs?: number | undefined;
}

export interface SearchInput extends SearchRequest {
  /**
   * Runs first in the search's own repeatable-read transaction; a throw refuses the read.
   * It may take only `FOR SHARE` or `FOR KEY SHARE` row locks, never `lockRoot` or
   * `FOR UPDATE`: the transaction is retried once on a serialization failure.
   */
  readonly authorize: (tx: Tx) => Promise<void>;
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
    if (/\s/u.test(query.charAt(index))) {
      index += 1;
      continue;
    }
    const negated = query[index] === '-';
    if (negated) {
      index += 1;
    }
    if (query[index] === '"') {
      const close = query.indexOf('"', index + 1);
      const end = close === -1 ? query.length : close;
      if (!negated) {
        terms.push(...words(query.slice(index + 1, end)));
      }
      index = end + 1;
      continue;
    }
    let end = index;
    while (end < query.length && !/\s/u.test(query.charAt(end))) {
      end += 1;
    }
    const token = query.slice(index, end);
    if (!negated && token.toLowerCase() !== 'or') {
      terms.push(...words(token));
    }
    index = end;
  }
  return terms;
}

/** Validates a content/metadata query before any SQL. */
function validateQuery(
  query: string,
  mode: SearchMode,
): InvalidQuery | undefined {
  if (typeof query !== 'string' || query.trim() === '') {
    return { kind: 'invalid-query', reason: 'empty' };
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return { kind: 'invalid-query', reason: 'too-long' };
  }
  if (query.includes('\0') || !query.isWellFormed()) {
    return { kind: 'invalid-query', reason: 'nul' };
  }
  if (mode === 'content' && positiveTerms(query).length === 0) {
    return { kind: 'invalid-query', reason: 'no-positive-terms' };
  }
  return undefined;
}

/** `LIKE` pattern matching `needle` as a case-sensitive substring (escape char `\`). */
export function likeContains(needle: string): string {
  return `%${needle.replace(/[\\%_]/g, '\\$&')}%`;
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
  if (key.score !== undefined) {
    payload.s = key.score;
  }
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
  ) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const { h, p, d, s, ...rest } = Object.fromEntries(Object.entries(value));
  if (Object.keys(rest).length > 0) {
    return undefined;
  }
  if (h !== binding) {
    return undefined;
  }
  if (typeof p !== 'string' || p.length === 0 || p.length > 320) {
    return undefined;
  }
  if (typeof d !== 'string' || !UUID.test(d)) {
    return undefined;
  }
  if (mode === 'content') {
    if (typeof s !== 'string' || !SCORE_TEXT.test(s)) {
      return undefined;
    }
    return { score: s, path: p, documentId: d };
  }
  if (s !== undefined) {
    return undefined;
  }
  return { path: p, documentId: d };
}

// ---------------------------------------------------------------------------
// SQL builders (pure; rendered by tests with PgDialect)
// ---------------------------------------------------------------------------

const cdv = collectionDocumentVersion;

function maskPredicate(masked: ReadonlySet<string>): SQL | undefined {
  return maskedOut(cdv.documentId, masked);
}

function where(parts: (SQL | undefined)[]): SQL {
  return sql.join(
    parts.filter((p): p is SQL => p !== undefined),
    sql` and `,
  );
}

/**
 * Indexed editions only. One native statement: scope members joined to their chunks by
 * (collection, body id), matched with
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
    after?.score === undefined
      ? sql`true`
      : sql`(h.score < ${after.score}::float4 or (h.score = ${after.score}::float4 and (h.path collate "C", h.document_id) > (${after.path} collate "C", ${after.documentId}::uuid)))`;
  return sql`
    with q as (select websearch_to_tsquery('simple', ${query}) as tsq),
    h as (
      select distinct on (${cdv.documentId})
        ${cdv.documentId} as document_id, ${cdv.versionId} as version_id,
        ${cdv.path} as path, ${cdv.bodyTextId} as body_text_id,
        ${collectionSearchChunk.startCp} as start_cp, ${collectionSearchChunk.endCp} as end_cp,
        ts_rank(${collectionSearchChunk.tsv}, q.tsq) as score
      from ${cdv}
      join ${collectionSearchChunk} on ${collectionSearchChunk.collectionId} = ${cdv.collectionId} and ${collectionSearchChunk.textId} = ${cdv.bodyTextId}
      cross join q
      where ${where([liveAt(ref), maskPredicate(masked)])}
        and ${collectionSearchChunk.tsv} @@ q.tsq
      order by ${cdv.documentId}, score desc, ${collectionSearchChunk.chunkOrdinal}
    ),
    page as (
      select * from h where ${keyset}
      order by h.score desc, h.path collate "C", h.document_id
      limit ${fetch}
    )
    select page.document_id, page.version_id, page.path, page.score::text as score,
      substr(${collectionSearchText.text}, page.start_cp + 1, page.end_cp - page.start_cp) as chunk_text,
      length(pre.t) - length(replace(pre.t, E'\n', '')) as lines_before,
      encode(sha256(convert_to(${collectionSearchText.text}, 'UTF8')), 'hex') = ${storedText.digest} as verified
    from page
    join ${collectionSearchText}
      on ${collectionSearchText.collectionId} = ${ref.collectionId}::uuid
      and ${collectionSearchText.textId} = page.body_text_id
    join ${storedText}
      on ${storedText.scopeId} = ${ref.collectionId}::uuid
      and ${storedText.id} = page.body_text_id
      and ${storedText.erasedAt} is null
    cross join lateral (select left(${collectionSearchText.text}, page.start_cp) as t) pre
    order by page.score desc, page.path collate "C", page.document_id`;
}

/**
 * Whether the edition's text is searchable from the derived projection: the head edition
 * (its bodies are open versions, hence indexed) or an edition adopted `eager`.
 */
export async function isIndexedEdition(
  tx: Tx,
  ref: EditionRef,
): Promise<boolean> {
  const { rows } = await tx.execute<{ indexed: boolean }>(sql`
    select (
      ${ref.edition}::int = (
        select max(${collectionEdition.edition}) from ${collectionEdition}
        where ${collectionEdition.collectionId} = ${ref.collectionId}::uuid
      )
      or exists (
        select 1 from ${collectionIndexedEdition}
        where ${collectionIndexedEdition.collectionId} = ${ref.collectionId}::uuid
          and ${collectionIndexedEdition.edition} = ${ref.edition}::int
          and ${collectionIndexedEdition.mode} = 'eager'
      )
    ) as indexed`);
  return rows[0]?.indexed === true;
}

/**
 * On-demand ranked search, step 1: the in-scope versions in the deterministic order
 * (path `C`, document id) with their stored body size. The projection is never read.
 */
export function buildOnDemandSelection(
  ref: EditionRef,
  masked: ReadonlySet<string>,
  fetch: number,
): SQL {
  return sql`
    select ${cdv.documentId} as document_id, ${cdv.versionId} as version_id,
      ${cdv.path} as path, ${cdv.bodyTextId} as text_id,
      ${storedText.byteLength} as byte_length
    from ${cdv}
    join ${storedText}
      on ${storedText.scopeId} = ${cdv.collectionId}
      and ${storedText.id} = ${cdv.bodyTextId}
    where ${where([liveAt(ref), maskPredicate(masked)])}
    order by ${cdv.path} collate "C", ${cdv.documentId}
    limit ${fetch}`;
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

interface ContentRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
  score: string;
  chunk_text: string | null;
  lines_before: string | number | null;
  verified: boolean;
}
interface MetadataRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
}

const isStatementTimeout = (error: unknown): boolean => {
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    if (errorField(e, 'code') === QUERY_CANCELED) {
      return true;
    }
    e = errorField(e, 'cause');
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
  if (term === undefined || chunkText === null) {
    return null;
  }
  const found = extractLines(chunkText, new RegExp(escapeRegExp(term), 'i'), {
    maxCountPerFile: 1,
  }).matches[0];
  return found === undefined ? null : linesBefore + found.line;
}

/** UTF-8 byte order, PostgreSQL's `C` collation for the text this package stores. */
const compareC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

/** A decoded body; its absence is a failure, never an empty text. */
function decoded(texts: ReadonlyMap<string, string>, textId: string): string {
  const text = texts.get(textId);
  if (text === undefined) {
    throw new Error('document text is missing');
  }
  return text;
}

/** Decode batch of on-demand ranked search: the deadline is checked between batches. */
const DECODE_BATCH_BODIES = 50;
const DECODE_BATCH_BYTES = 8 * 1024 * 1024;

interface OnDemandOutcome {
  readonly items: SearchItem[];
  readonly keys: CursorKey[];
  readonly incomplete: boolean;
}

const setStatementTimeout = (tx: Tx, ms: number) =>
  tx.execute(
    sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(ms)))}, true)`,
  );

/**
 * Ranked content search over an edition whose text is not indexed (STOR-INV-1 §7.1). The
 * in-scope bodies, taken as the deterministic path-ordered prefix within the 500-body and
 * 64 MiB working bounds, are decoded and ranked with the per-chunk expression of
 * `searchDocuments`; nothing is persisted. Any truncation, and the wall-clock deadline
 * (`deadline`, an absolute `performance.now()` instant), set `incomplete`. Every page
 * ranks the same prefix, so `incomplete` repeats on every page.
 */
async function searchOnDemand(
  tx: Tx,
  scope: EditionRef,
  input: SearchRequest,
  masked: ReadonlySet<string>,
  after: CursorKey | undefined,
  fetch: number,
  deadline: number,
): Promise<OnDemandOutcome> {
  const none: OnDemandOutcome = { items: [], keys: [], incomplete: true };
  const { rows } = await tx.execute<{
    document_id: string;
    version_id: string;
    path: string;
    text_id: string;
    byte_length: number | string;
  }>(buildOnDemandSelection(scope, masked, MAX_WORKING_BODIES + 1));
  const { prefix, incomplete } = rankingPrefix(
    rows.map((row) => ({ ...row, byteLength: Number(row.byte_length) })),
  );

  const texts = new Map<string, string>();
  for (let from = 0; from < prefix.length;) {
    if (performance.now() >= deadline) {
      return none;
    }
    const textIds: string[] = [];
    let bytes = 0;
    for (const row of prefix.slice(from)) {
      const size = row.byteLength;
      if (
        textIds.length >= DECODE_BATCH_BODIES ||
        (textIds.length > 0 && bytes + size > DECODE_BATCH_BYTES)
      ) {
        break;
      }
      textIds.push(row.text_id);
      bytes += size;
      from += 1;
    }
    for (const [textId, text] of await readBodies(
      tx,
      scope.collectionId,
      textIds,
    )) {
      texts.set(textId, text);
    }
  }
  const remaining = deadline - performance.now();
  if (remaining <= 0) {
    return none;
  }
  await setStatementTimeout(tx, remaining);

  const bodies = prefix.map((row) => ({
    id: row.document_id,
    text: decoded(texts, row.text_id),
  }));
  const ranked = await rankWorkingBodies(tx, bodies, input.query);
  if (ranked.kind !== 'ok') {
    throw new Error(`on-demand ranking refused: ${ranked.kind}`);
  }
  const byId = new Map(prefix.map((row) => [row.document_id, row]));
  const afterScore =
    after?.score === undefined ? undefined : Number(after.score);
  const ordered = ranked.ranked
    .flatMap((hit) => {
      const row = byId.get(hit.id);
      return row === undefined ? [] : [{ hit, row }];
    })
    .sort(
      (a, b) =>
        b.hit.score - a.hit.score ||
        compareC(a.row.path, b.row.path) ||
        compareC(a.row.document_id, b.row.document_id),
    )
    .filter(
      ({ hit, row }) =>
        after === undefined ||
        afterScore === undefined ||
        hit.score < afterScore ||
        (hit.score === afterScore &&
          (compareC(row.path, after.path) ||
            compareC(row.document_id, after.documentId)) > 0),
    )
    .slice(0, fetch);

  return {
    items: ordered.map(({ hit, row }) => ({
      documentId: row.document_id,
      versionId: row.version_id,
      path: row.path,
      line: hit.line,
      score: hit.score,
    })),
    keys: ordered.map(({ hit, row }) => ({
      score: String(hit.score),
      path: row.path,
      documentId: row.document_id,
    })),
    incomplete,
  };
}

/** A validated search, before any SQL. */
interface SearchPlan {
  readonly masked: ReadonlySet<string>;
  readonly limit: number;
  readonly binding: string;
  readonly after: CursorKey | undefined;
  readonly timeoutMs: number;
}

function planSearch(
  scope: EditionRef,
  input: SearchRequest,
):
  | { readonly plan: SearchPlan }
  | { readonly refused: InvalidQuery | InvalidCursor } {
  const invalid = validateQuery(input.query, input.mode);
  if (invalid !== undefined) {
    return { refused: invalid };
  }
  const normalized = normalizeMaskedIds(input.maskedDocumentIds);
  if (!normalized.ok) {
    return { refused: { kind: 'invalid-query', reason: normalized.reason } };
  }
  const limit = Math.min(Math.max(Math.floor(input.limit) || 1, 1), MAX_PAGE);
  const binding = cursorBinding(scope, input.mode, input.query);
  let after: CursorKey | undefined;
  if (input.cursor !== undefined) {
    after = decodeCursor(input.cursor, binding, input.mode);
    if (after === undefined) {
      return { refused: { kind: 'invalid-cursor' } };
    }
  }
  const timeoutMs = Math.max(
    1,
    Math.floor(input.statementTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS),
  );
  return { plan: { masked: normalized.ids, limit, binding, after, timeoutMs } };
}

async function rankInSnapshot(
  tx: Tx,
  scope: EditionRef,
  input: SearchRequest,
  { masked, limit, binding, after, timeoutMs }: SearchPlan,
  startedAt: number,
): Promise<SearchResult> {
  if (!(await editionExists(tx, scope))) {
    return NOT_AVAILABLE;
  }
  const indexed =
    input.mode === 'metadata' || (await isIndexedEdition(tx, scope));
  await setStatementTimeout(tx, timeoutMs);
  const fetch = limit + 1;
  let items: SearchItem[];
  let keys: CursorKey[];
  let incomplete = false;
  try {
    if (input.mode === 'content' && !indexed) {
      // A savepoint: a statement timeout aborts only the savepoint, so the
      // enclosing transaction still commits and the timeout is `incomplete`.
      const outcome = await tx.transaction((sp) =>
        searchOnDemand(
          sp,
          scope,
          input,
          masked,
          after,
          fetch,
          startedAt + timeoutMs,
        ),
      );
      ({ items, keys, incomplete } = outcome);
    } else if (input.mode === 'content') {
      const { rows } = await tx.transaction((sp) =>
        sp.execute<ContentRow>(
          buildContentStatement(scope, input.query, masked, after, fetch),
        ),
      );
      if (rows.some((row) => !row.verified)) {
        throw new CorruptContentError('search text does not match its body');
      }
      items = rows.map((row) => ({
        documentId: row.document_id,
        versionId: row.version_id,
        path: row.path,
        line: localizeLine(
          input.query,
          row.chunk_text,
          Number(row.lines_before ?? 0),
        ),
        score: Number(row.score),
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
      keys = rows.map((row) => ({
        path: row.path,
        documentId: row.document_id,
      }));
    }
  } catch (error) {
    if (isStatementTimeout(error)) {
      return { kind: 'ok', items: [], incomplete: true };
    }
    throw error;
  }
  const page = items.slice(0, limit);
  const lastKey = keys[limit - 1];
  const more = items.length > limit && lastKey !== undefined;
  return {
    kind: 'ok',
    items: page,
    ...(more ? { nextCursor: encodeCursor(binding, lastKey) } : {}),
    ...(incomplete ? { incomplete: true as const } : {}),
  };
}

/**
 * `searchDocuments` inside the caller's `REPEATABLE READ` transaction, for a caller that reads
 * other data from the same snapshot. The caller has authorized the read in that transaction.
 * It leaves `statement_timeout` set locally to the search budget.
 */
export async function searchDocumentsAt(
  tx: Tx,
  scope: EditionRef,
  input: SearchRequest,
): Promise<SearchResult> {
  const startedAt = performance.now();
  const planned = planSearch(scope, input);
  if ('refused' in planned) {
    return planned.refused;
  }
  const { rows } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  if (rows[0]?.level !== 'repeatable read') {
    throw new Error(
      `searchDocumentsAt requires a REPEATABLE READ transaction, found ${rows[0]?.level ?? 'unknown'}`,
    );
  }
  return rankInSnapshot(tx, scope, input, planned.plan, startedAt);
}

export async function searchDocuments(
  db: Db,
  scope: EditionRef,
  input: SearchInput,
): Promise<SearchResult> {
  const planned = planSearch(scope, input);
  if ('refused' in planned) {
    return planned.refused;
  }

  const startedAt = performance.now();
  const run = (): Promise<SearchResult> =>
    db.transaction(
      async (tx): Promise<SearchResult> => {
        await input.authorize(tx);
        return rankInSnapshot(tx, scope, input, planned.plan, startedAt);
      },
      { isolationLevel: 'repeatable read' },
    );
  return retryOnSerializationFailure(run);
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
  /** 1-based line of the first positive term in the best chunk, as the indexed search gives it. */
  readonly line: number | null;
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

/** Rows `{id, ord, chunk}` for every chunk of every body, and each body's chunks; pure, bounds checked here. */
export function workingChunkRows(bodies: readonly WorkingBody[]):
  | {
      rows: { id: string; ord: number; chunk: string }[];
      chunks: Map<string, string[]>;
    }
  | Extract<RankWorkingResult, { kind: 'invalid-bodies' }> {
  if (bodies.length > MAX_WORKING_BODIES) {
    return { kind: 'invalid-bodies', reason: 'too-many' };
  }
  // Every size is checked before any body is split, so refused input costs no splitting.
  const seen = new Set<string>();
  let total = 0;
  for (const body of bodies) {
    if (seen.has(body.id)) {
      return { kind: 'invalid-bodies', reason: 'duplicate-id' };
    }
    seen.add(body.id);
    // Bound on UTF-16 length first so an absurd string is never hashed or split.
    if (body.text.length > MAX_BODY_BYTES) {
      return { kind: 'invalid-bodies', reason: 'too-large' };
    }
    const bytes = Buffer.byteLength(body.text, 'utf8');
    if (bytes > MAX_BODY_BYTES) {
      return { kind: 'invalid-bodies', reason: 'too-large' };
    }
    total += bytes;
    if (total > MAX_WORKING_TOTAL_BYTES) {
      return { kind: 'invalid-bodies', reason: 'total-too-large' };
    }
  }
  const rows: { id: string; ord: number; chunk: string }[] = [];
  const chunked = new Map<string, string[]>();
  for (const body of bodies) {
    if (!body.text.isWellFormed()) {
      return { kind: 'invalid-bodies', reason: 'ill-formed' };
    }
    if (body.text.includes('\0')) {
      return { kind: 'invalid-bodies', reason: 'nul' };
    }
    const chunks = chunkTexts(body.text, chunkBounds(body.text));
    chunked.set(body.id, chunks);
    chunks.forEach((chunk, ord) => rows.push({ id: body.id, ord, chunk }));
  }
  return { rows, chunks: chunked };
}

/** Same per-chunk expression as `searchDocuments`, over text not in the index. */
function buildWorkingStatement(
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
 * Ranks text outside the index (on-demand editions, Story Play working text) with the
 * per-chunk expression of `searchDocuments` and localizes the line in the best chunk as the
 * indexed search does; no whole-body vector is built. Runs in the caller's transaction.
 * Callers merge the result with base results under (score desc, path C, document id).
 */
export async function rankWorkingBodies(
  tx: Tx,
  bodies: readonly WorkingBody[],
  query: string,
): Promise<RankWorkingResult> {
  const invalid = validateQuery(query, 'content');
  if (invalid !== undefined) {
    return invalid;
  }
  const prepared = workingChunkRows(bodies);
  if ('kind' in prepared) {
    return prepared;
  }
  if (prepared.rows.length === 0) {
    return { kind: 'ok', ranked: [] };
  }
  const { rows } = await tx.execute<{
    id: string;
    score: string;
    best_chunk: number;
  }>(buildWorkingStatement(prepared.rows, query));
  return {
    kind: 'ok',
    ranked: rows
      .map((row) => {
        const chunks = prepared.chunks.get(row.id) ?? [];
        const best = row.best_chunk;
        const linesBefore = chunks
          .slice(0, best)
          .reduce((count, chunk) => count + chunk.split('\n').length - 1, 0);
        return {
          id: row.id,
          score: Number(row.score),
          line: localizeLine(query, chunks[best] ?? null, linesBefore),
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        if (a.id === b.id) {
          return 0;
        }
        return a.id < b.id ? -1 : 1;
      }),
  };
}
