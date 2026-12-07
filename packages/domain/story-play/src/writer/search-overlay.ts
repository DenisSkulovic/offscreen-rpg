import { and, eq, sql } from 'drizzle-orm';
import {
  chunkBounds,
  chunkTexts,
  localizeLine,
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
  rankWorkingBodies,
  searchDocumentsAt,
  type Db,
  type EditionRef,
  type SearchItem,
  type SearchResult,
  type Tx,
} from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { FenceIdentity } from '../attempts/fence.js';
import { readContentTexts } from '../content/content.js';
import {
  storyPlayWorkingRevision,
  workingFile,
  workingSet,
} from '../db/tables.js';
import { GREP_DEADLINE_MS, snapshotChecks } from '../working/grep.js';

const QUERY_CANCELED = '57014';
const SERIALIZATION_FAILURE = '40001';

/** Live working documents ranked against the query, `incomplete` when a bound or the deadline cut them. */
export interface WorkingRank {
  readonly items: readonly (SearchItem & { readonly score: number })[];
  readonly incomplete: boolean;
}

const compareC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));

/**
 * Merges the masked base page with the ranked working documents under
 * (score desc, path C, document id) before `limit` (WVW-07 overlay search). Pure. A result the
 * merge cuts from the first page (base or working) cannot be resumed from the base cursor
 * (cursor pages are base only), so any cut is reported as `incomplete`, never silently dropped.
 */
export function mergeOverlaySearch(
  base: Extract<SearchResult, { kind: 'ok' }>,
  working: WorkingRank,
  limit: number,
): SearchResult {
  const scored = base.items.map((item) => ({ item, score: item.score ?? 0 }));
  const all = [
    ...scored,
    ...working.items.map((item) => ({ item, score: item.score })),
  ].sort(
    (a, b) =>
      b.score - a.score ||
      compareC(a.item.path, b.item.path) ||
      compareC(a.item.documentId, b.item.documentId),
  );
  const page = all.slice(0, limit);
  const cut = all.length > limit;
  return {
    kind: 'ok',
    items: page.map(({ item }) => ({
      documentId: item.documentId,
      versionId: item.versionId,
      path: item.path,
      line: item.line,
    })),
    // The base cursor stays valid for later base pages; a cut working item is never on one.
    ...(base.nextCursor === undefined ? {} : { nextCursor: base.nextCursor }),
    ...(base.incomplete === true || working.incomplete || cut
      ? { incomplete: true as const }
      : {}),
  };
}

export interface OverlaySearchParts {
  readonly query: {
    readonly query: string;
    readonly mode: 'content' | 'metadata';
    readonly limit: number;
    readonly cursor?: string;
  };
  readonly signal: AbortSignal;
  /** The base edition search with the working ids masked, under the given statement budget. */
  readonly base: (budgetMs: number) => Promise<SearchResult>;
  /** Ranks the live working bodies; must return when `deadlineAt` (performance.now) passes. */
  readonly working: (deadlineAt: number) => Promise<WorkingRank>;
  /** The operation deadline (`performance.now`); absent, it starts here. */
  readonly deadlineAt?: number;
}

const remainingMs = (deadlineAt: number): number =>
  Math.max(1, Math.floor(deadlineAt - performance.now()));

const boundStatements = (tx: Tx, deadlineAt: number) =>
  tx.execute(
    sql`select set_config('statement_timeout', ${String(remainingMs(deadlineAt))}, true)`,
  );

/** Masked base results plus ranked working bodies, one deadline. Metadata mode and later pages are base only. */
export async function overlaySearch(
  parts: OverlaySearchParts,
): Promise<SearchResult> {
  const deadlineAt = parts.deadlineAt ?? performance.now() + GREP_DEADLINE_MS;
  const remaining = (): number => remainingMs(deadlineAt);
  if (parts.signal.aborted) return { kind: 'ok', items: [], incomplete: true };
  const base = await parts.base(remaining());
  if (
    base.kind !== 'ok' ||
    parts.query.mode !== 'content' ||
    parts.query.cursor !== undefined
  )
    return base;
  const working: WorkingRank =
    parts.signal.aborted || performance.now() >= deadlineAt
      ? { items: [], incomplete: true }
      : await parts.working(deadlineAt);
  return mergeOverlaySearch(base, working, parts.query.limit);
}

const hasCode = (error: unknown, code: string): boolean => {
  for (
    let e = error as { code?: unknown; cause?: unknown } | undefined, d = 0;
    e && d < 5;
    d++
  ) {
    if (e.code === code) return true;
    e = e.cause as typeof e;
  }
  return false;
};
const isCanceled = (error: unknown): boolean => hasCode(error, QUERY_CANCELED);

export interface RankLiveWorkingOptions {
  /** The caller's authorized snapshot transaction. */
  readonly tx: Tx;
  readonly storyId: string;
  readonly setId: string;
  readonly query: string;
  readonly signal: AbortSignal;
  readonly deadlineAt: number;
}

/**
 * Live candidate bodies of the working set, ranked with the base search's per-chunk expression,
 * read from the caller's snapshot. A savepoint holds every statement: one cancelled at the
 * deadline loses only this part, and the snapshot transaction stays usable.
 */
export async function rankLiveWorking(
  o: RankLiveWorkingOptions,
): Promise<WorkingRank> {
  const none: WorkingRank = { items: [], incomplete: true };
  try {
    return await o.tx.transaction(async (tx: Tx): Promise<WorkingRank> => {
      await boundStatements(tx, o.deadlineAt);
      const rows = await tx
        .select({
          documentId: workingFile.documentId,
          path: workingFile.path,
          revision: workingFile.revision,
          digest: storyPlayWorkingRevision.contentDigest,
        })
        .from(workingFile)
        .innerJoin(
          storyPlayWorkingRevision,
          and(
            eq(storyPlayWorkingRevision.workingSetId, workingFile.workingSetId),
            eq(storyPlayWorkingRevision.documentId, workingFile.documentId),
            eq(
              storyPlayWorkingRevision.revisionSeq,
              workingFile.currentRevisionSeq,
            ),
          ),
        )
        .where(
          and(
            eq(workingFile.workingSetId, o.setId),
            eq(workingFile.area, 'candidate'),
            eq(workingFile.state, 'live'),
          ),
        )
        .orderBy(sql`${workingFile.path} collate "C"`)
        .limit(MAX_WORKING_BODIES + 1);
      let incomplete = rows.length > MAX_WORKING_BODIES;
      const live = rows
        .slice(0, MAX_WORKING_BODIES)
        .flatMap((r) =>
          r.digest === null ? [] : [{ ...r, digest: r.digest }],
        );
      if (live.length === 0) return { items: [], incomplete };
      const texts = new Map<string, string>();
      const digests = [...new Set(live.map((r) => r.digest))];
      for (let i = 0; i < digests.length; i += 16) {
        if (o.signal.aborted || performance.now() >= o.deadlineAt) return none;
        for (const [d, t] of await readContentTexts(
          tx,
          o.storyId,
          digests.slice(i, i + 16),
        ))
          texts.set(d, t);
      }
      let total = 0;
      const bodies: { id: string; text: string }[] = [];
      for (const r of live) {
        const text = texts.get(r.digest);
        if (text === undefined) continue;
        total += Buffer.byteLength(text);
        if (total > MAX_WORKING_TOTAL_BYTES) {
          incomplete = true;
          break;
        }
        bodies.push({ id: r.documentId, text });
      }
      if (o.signal.aborted || performance.now() >= o.deadlineAt) return none;
      await boundStatements(tx, o.deadlineAt);
      const ranked = await rankWorkingBodies(tx, bodies, o.query);
      if (ranked.kind !== 'ok') return none;
      const byId = new Map(live.map((r) => [r.documentId, r]));
      return {
        incomplete,
        items: ranked.ranked.flatMap((hit) => {
          const row = byId.get(hit.id);
          const text = texts.get(row?.digest ?? '');
          if (row === undefined || text === undefined) return [];
          const chunks = chunkTexts(text, chunkBounds(text));
          const linesBefore = chunks
            .slice(0, hit.bestChunk)
            .reduce((n, c) => n + c.split('\n').length - 1, 0);
          return [
            {
              documentId: row.documentId,
              versionId: `working:${row.revision}`,
              path: row.path,
              line: localizeLine(
                o.query,
                chunks[hit.bestChunk] ?? null,
                linesBefore,
              ),
              score: hit.score,
            },
          ];
        }),
      };
    });
  } catch (error) {
    if (isCanceled(error)) return none;
    throw error;
  }
}

export interface OverlaySearchHostOptions {
  readonly db: Db;
  readonly edition: EditionRef;
  readonly identity: FenceIdentity;
  readonly setId: string;
  /** Ids the working set changed or removed, read in the search's snapshot. */
  readonly maskedIds: (tx: Tx) => Promise<Set<string>>;
  readonly deadlineMs?: number;
}

/** The set is this attempt's and still open. */
async function requireOpenSet(
  tx: Tx,
  setId: string,
  attemptId: string,
): Promise<void> {
  const [set] = await tx
    .select({ attemptId: workingSet.attemptId, status: workingSet.status })
    .from(workingSet)
    .where(eq(workingSet.id, setId));
  if (set?.attemptId !== attemptId || set.status !== 'open')
    throw new AuthorityDenied();
}

/**
 * The `search_documents` read over the working overlay (WVW-07 CHANGE "Read fence"): one
 * `REPEATABLE READ` transaction holds the lock-free authority and set checks, the masked ids,
 * the base search and the working ranking, so base and overlay are the same state. One retry on
 * 40001 while opening. It takes no row lock and records no effect.
 */
export function createOverlaySearch(
  o: OverlaySearchHostOptions,
): (
  query: OverlaySearchParts['query'],
  signal: AbortSignal,
) => Promise<SearchResult> {
  return async (query, signal) => {
    const deadlineAt = performance.now() + (o.deadlineMs ?? GREP_DEADLINE_MS);
    for (let attempt = 0; ; attempt += 1) {
      let opened = false;
      try {
        return await o.db.transaction(
          async (tx) => {
            await boundStatements(tx, deadlineAt);
            await snapshotChecks(tx, o.identity);
            await requireOpenSet(tx, o.setId, o.identity.attemptId);
            opened = true;
            const masked = await o.maskedIds(tx);
            return overlaySearch({
              query,
              signal,
              deadlineAt,
              base: (budgetMs) =>
                searchDocumentsAt(tx, o.edition, {
                  ...query,
                  maskedDocumentIds: masked,
                  statementTimeoutMs: budgetMs,
                }),
              working: (until) =>
                rankLiveWorking({
                  tx,
                  storyId: o.identity.storyId,
                  setId: o.setId,
                  query: query.query,
                  signal,
                  deadlineAt: until,
                }),
            });
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
      } catch (error) {
        if (!opened && attempt === 0 && hasCode(error, SERIALIZATION_FAILURE))
          continue;
        // A statement outside the savepoints met the deadline: bounded, never a silent miss.
        if (isCanceled(error))
          return { kind: 'ok', items: [], incomplete: true };
        throw error;
      }
    }
  };
}
