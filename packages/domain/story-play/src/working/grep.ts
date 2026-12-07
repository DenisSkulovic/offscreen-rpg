import {
  FilesystemError,
  UnsupportedGrepPatternError,
} from '@mastra/core/workspace';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import {
  boundedMatch,
  grepEdition,
  type BoundedMatcher,
  type BoundedMatchStop,
  type Db,
  type EditionRef,
  type Tx,
} from '@offscreen/document-collections';
import { AuthorityDenied, readCurrentParticipant } from '@offscreen/stories';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence, FenceIdentity } from '../attempts/fence.js';
import { ContentErasedError, readContentTexts } from '../content/content.js';
import { recordEffect, type Invocation } from '../effects/effects.js';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables.js';
import { toWorkingPath, type WorkingArea } from './views.js';

/** One aggregate operation deadline (semaphore wait, SQL pages, decoding, overlay, matching). */
export const GREP_DEADLINE_MS = 5000;
export const MAX_GREP_RESULTS = 1000;
/** Serialized result budget; a larger result is cut and reported as `result-limit`. */
export const MAX_GREP_OUTPUT_BYTES = 60 * 1024;
const QUERY_CANCELED = '57014';
const SERIALIZATION_FAILURE = '40001';

export type GrepIncomplete =
  null | 'deadline' | 'aborted' | 'resource' | 'scan-limit' | 'result-limit';

export interface GrepMatch {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly text: string;
  readonly before?: string[];
  readonly after?: string[];
}

export interface GrepOutput {
  readonly matches: GrepMatch[];
  readonly incomplete: GrepIncomplete;
}

export interface GrepRequest {
  readonly pattern: string;
  /** Mount-relative search root ('' = the whole mount). */
  readonly path: string;
  readonly caseSensitive: boolean;
  readonly contextLines: number;
  readonly maxResults: number;
}

/** The model sent a pattern or path this mount refuses. Recoverable, known-no-effect. */
export class GrepRefusal extends FilesystemError {
  constructor(code: 'unsupported-pattern' | 'pattern-too-long', path: string) {
    super(code, code, path);
    this.name = 'GrepRefusal';
  }
}

export interface OverlayGrepOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly userId: string;
  readonly attemptId: string;
  readonly executorRef: string;
  readonly setId: string;
  readonly area: WorkingArea;
  /** The locking write-side fence, used once in the final effect transaction. */
  readonly fence: Fence;
  readonly invocation: Invocation;
  readonly signal: AbortSignal;
  readonly scope?: string;
  readonly deadlineMs?: number;
}

type Stop = BoundedMatchStop | 'scan-limit';

const stopOf = (error: unknown): BoundedMatchStop | undefined =>
  (error as { name?: unknown } | null)?.name === 'BoundedMatchStopped'
    ? (error as { reason: BoundedMatchStop }).reason
    : undefined;

const errorCode = (error: unknown): unknown => {
  for (
    let e = error as { code?: unknown; cause?: unknown } | undefined, d = 0;
    e && d < 5;
    d++
  ) {
    if (e.code !== undefined) return e.code;
    e = e.cause as typeof e;
  }
  return undefined;
};

const compareC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));

interface Hit {
  readonly path: string;
  readonly documentId: string;
  readonly revision: number;
  readonly matches: readonly {
    line: number;
    column: number;
    text: string;
    before?: string[];
    after?: string[];
  }[];
}

/**
 * Merges per-document hits in `C` path order and cuts at `maxResults` matching lines and the
 * serialized byte budget. Pure.
 */
export function mergeHits(
  hits: readonly Hit[],
  maxResults: number,
  maxBytes: number = MAX_GREP_OUTPUT_BYTES,
): { matches: GrepMatch[]; docs: Hit[]; truncated: boolean } {
  const matches: GrepMatch[] = [];
  const docs: Hit[] = [];
  let bytes = 0;
  for (const hit of [...hits].sort((a, b) => compareC(a.path, b.path))) {
    let used = false;
    for (const m of hit.matches) {
      const entry: GrepMatch = { path: hit.path, ...m };
      const size = Buffer.byteLength(JSON.stringify(entry));
      if (matches.length >= maxResults || bytes + size > maxBytes)
        return { matches, docs, truncated: true };
      bytes += size;
      matches.push(entry);
      if (!used) docs.push(hit);
      used = true;
    }
  }
  return { matches, docs, truncated: false };
}

/**
 * Overlay grep of one working mount (WVW-07 CHANGE "Search and grep over the overlay"; README
 * "Grep safety"): one explicit `REPEATABLE READ` read transaction with lock-free snapshot
 * checks (one retry on 40001 while opening), the masked base through `grepEdition`, then
 * the live working bodies, all matched between statements in one bounded worker (never
 * under a lock), each statement under the remaining deadline, the in-flight query
 * cancelled on abort; then one short locking effect transaction before anything returns.
 */
export async function overlayGrep(
  options: OverlayGrepOptions,
  request: GrepRequest,
): Promise<GrepOutput> {
  const { db, storyId, area, signal, invocation } = options;
  const scope = request.path;
  const effectScope = options.scope ?? `working:${area}`;
  /** The effect transaction: shared content scope lock, member, attempt; a failed fence returns nothing. */
  const recordOutcome = (
    status: 'ok' | 'recoverable',
    docs: readonly { documentId: string; revision: number }[],
  ): Promise<void> =>
    db.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      const grant = await options.fence(tx);
      await recordEffect(tx, {
        attemptId: grant.attemptId,
        invocation,
        status,
        served: docs.map((d) => ({
          scope: effectScope,
          document_id: d.documentId,
          revision: d.revision,
        })),
      });
    });
  const refuse = async (
    code: ConstructorParameters<typeof GrepRefusal>[0],
  ): Promise<never> => {
    const refusal = new GrepRefusal(code, scope);
    try {
      await recordOutcome('recoverable', []);
    } catch (cause) {
      if (!(cause instanceof AuthorityDenied)) throw cause;
    }
    throw refusal;
  };
  if (request.pattern.length > 1000) return refuse('pattern-too-long');
  const flags = request.caseSensitive ? 'g' : 'gi';
  try {
    new RegExp(request.pattern, flags);
  } catch {
    return refuse('unsupported-pattern');
  }
  const deadlineAt =
    performance.now() + (options.deadlineMs ?? GREP_DEADLINE_MS);
  const limit = request.maxResults + 1;

  let matcher: BoundedMatcher;
  try {
    matcher = await boundedMatch({
      source: request.pattern,
      flags,
      deadlineAt,
      signal,
    });
  } catch (error) {
    const reason = stopOf(error);
    if (reason === undefined) throw error;
    await recordOutcome('ok', []);
    return { matches: [], incomplete: reason };
  }
  let hits: Hit[];
  let stop: Stop | undefined;
  try {
    for (let attempt = 0; ; attempt += 1) {
      let opened = false;
      try {
        const out = await db.transaction(
          async (tx) => {
            await snapshotChecks(tx, options);
            opened = true;
            return readSnapshot(
              tx,
              options,
              request,
              matcher,
              deadlineAt,
              limit,
            );
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
        hits = out.hits;
        stop = out.stop;
        break;
      } catch (error) {
        if (
          !opened &&
          attempt === 0 &&
          errorCode(error) === SERIALIZATION_FAILURE
        )
          continue;
        throw error;
      }
    }
  } catch (error) {
    if (error instanceof GrepRefusal)
      return refuse(error.code as ConstructorParameters<typeof GrepRefusal>[0]);
    throw error;
  } finally {
    await matcher.close();
  }

  const merged = mergeHits(hits, request.maxResults);
  const incomplete: GrepIncomplete =
    stop ??
    (merged.truncated || merged.matches.length > request.maxResults
      ? 'result-limit'
      : null);

  await recordOutcome('ok', merged.docs);
  for (const d of merged.docs)
    invocation.observe({
      kind: 'served',
      scope: effectScope,
      documentId: d.documentId,
      revision: d.revision,
    });
  return { matches: merged.matches, incomplete };
}

/** Lock-free member and attempt checks inside a snapshot (the effect transaction re-checks with locks). */
export async function snapshotChecks(tx: Tx, o: FenceIdentity): Promise<void> {
  await readCurrentParticipant(tx, {
    storyId: o.storyId,
    userId: o.userId,
    capability: 'play',
  });
  const [attempt] = await tx
    .select({
      status: storyPlayAttempt.status,
      executorRef: storyPlayAttempt.executorRef,
    })
    .from(storyPlayAttempt)
    .innerJoin(
      storyPlayAdmission,
      eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
    )
    .where(
      and(
        eq(storyPlayAttempt.id, o.attemptId),
        eq(storyPlayAdmission.storyId, o.storyId),
      ),
    );
  if (
    attempt === undefined ||
    attempt.status !== 'running' ||
    attempt.executorRef !== o.executorRef
  )
    throw new AuthorityDenied();
}

/**
 * Cancels the backend's running statement when the operation aborts, and only then: a cancel
 * is sent only while a tracked statement is in flight, is kept, and `settle` awaits it, so
 * none can reach a later statement or a connection already back in the pool.
 */
export interface StatementCanceller {
  /** Runs one statement (or statement group) of the read transaction under cancellation. */
  track<T>(run: () => Promise<T>): Promise<T>;
  /** Detaches the abort listener and awaits every cancel sent; call before the transaction ends. */
  settle(): Promise<void>;
}

export function statementCanceller(
  cancelBackend: () => Promise<unknown>,
  signal: AbortSignal,
): StatementCanceller {
  let inFlight = 0;
  let settled = false;
  const pending: Promise<unknown>[] = [];
  const cancel = (): void => {
    if (inFlight > 0 && !settled)
      pending.push(cancelBackend().catch(() => undefined));
  };
  signal.addEventListener('abort', cancel, { once: true });
  return {
    async track<T>(run: () => Promise<T>): Promise<T> {
      if (signal.aborted)
        throw Object.assign(new Error('aborted'), { code: QUERY_CANCELED });
      inFlight += 1;
      try {
        return await run();
      } finally {
        inFlight -= 1;
      }
    },
    async settle(): Promise<void> {
      settled = true;
      signal.removeEventListener('abort', cancel);
      await Promise.all(pending);
    },
  };
}

async function readSnapshot(
  snapshot: Tx,
  o: OverlayGrepOptions,
  request: GrepRequest,
  matcher: BoundedMatcher,
  deadlineAt: number,
  limit: number,
): Promise<{ hits: Hit[]; stop: Stop | undefined }> {
  const { db, setId, area, signal, storyId } = o;
  const scope = request.path;
  const { rows: pidRows } = await snapshot.execute<{ pid: number }>(
    sql`select pg_backend_pid() as pid`,
  );
  const pid = pidRows[0]?.pid;
  const canceller = statementCanceller(
    () => db.execute(sql`select pg_cancel_backend(${pid})`),
    signal,
  );
  const hits: Hit[] = [];
  let stop: Stop | undefined;
  try {
    // One savepoint around the page statements: a cancelled statement (deadline or abort)
    // aborts only the savepoint, so the snapshot transaction stays usable and commits with the
    // hits collected so far.
    await snapshot.transaction(async (tx) => {
      const exec = <R extends Record<string, unknown>>(query: SQL) =>
        canceller.track(() => tx.execute<R>(query));
      const budget = async (): Promise<void> => {
        const remaining = deadlineAt - performance.now();
        if (remaining <= 0)
          throw Object.assign(new Error('deadline'), { code: QUERY_CANCELED });
        await exec(
          sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(remaining)))}, true)`,
        );
      };
      await budget();
      const { rows: setRows } = await exec<{
        attempt_id: string;
        status: string;
        collection_id: string;
        base_edition: number;
      }>(
        sql`select attempt_id, status, collection_id, base_edition from working_set where id = ${setId}`,
      );
      const set = setRows[0];
      if (
        set === undefined ||
        set.attempt_id !== o.attemptId ||
        set.status !== 'open'
      )
        throw new AuthorityDenied();

      // Candidate overlay: identity masking (a discarded base document shows its base again).
      let masked = new Set<string>();
      if (area === 'candidate') {
        await budget();
        const { rows } = await exec<{ document_id: string }>(sql`
        select document_id from working_file
        where working_set_id = ${setId} and state in ('live', 'removed')`);
        masked = new Set(rows.map((r) => r.document_id));
      }

      // Live working bodies of this area under the scope.
      await budget();
      const { rows: working } = await exec<{
        document_id: string;
        path: string;
        revision: string | number;
        digest: string;
      }>(sql`
      select f.document_id, f.path, f.revision, r.content_digest as digest
      from working_file f
      join story_play_working_revision r
        on r.working_set_id = f.working_set_id and r.document_id = f.document_id
       and r.revision_seq = f.current_revision_seq
      where f.working_set_id = ${setId} and f.area = ${area} and f.state = 'live'
        and (${scope} = '' or f.path = ${scope} or starts_with(f.path, ${`${scope}/`}))
      order by f.path collate "C"`);

      const matched = new Map<string, Hit['matches']>();
      let baseHits: { path: string; matches: Hit['matches'] }[] = [];
      if (area === 'candidate') {
        const ref: EditionRef = {
          collectionId: set.collection_id,
          edition: Number(set.base_edition),
        };
        try {
          const base = await canceller.track(() =>
            grepEdition(tx, ref, {
              pattern: request.pattern,
              path: scope,
              caseSensitive: request.caseSensitive,
              maxTotalMatches: limit,
              contextLines: request.contextLines,
              maskedDocumentIds: masked,
              deadlineAt,
              signal,
              matcher: (text, bounds) => matcher.matchBody(text, bounds),
            }),
          );
          baseHits = base.results.map((r) => ({
            path: r.path,
            matches: r.matches as Hit['matches'],
          }));
          if (base.incomplete === 'scan-bytes') stop = 'scan-limit';
          else if (base.incomplete === 'statement-timeout') stop = 'deadline';
          else if (base.incomplete !== undefined) stop = base.incomplete;
        } catch (error) {
          if (error instanceof UnsupportedGrepPatternError)
            throw new GrepRefusal('unsupported-pattern', scope);
          throw error;
        }
      }

      // Resolve base hits before the working scan. A later deadline abort must keep
      // the snapshot already read; the id lookup is the same edition predicate.
      if (baseHits.length > 0) {
        const absolute = (rel: string): string =>
          scope === '' ? rel : `${scope}/${rel}`;
        const wanted = [
          ...new Set(baseHits.flatMap((h) => [absolute(h.path), scope])),
        ].filter((p) => p !== '');
        await budget();
        const { rows } = await exec<{
          path: string;
          document_id: string;
        }>(sql`
        select v.path, v.document_id from collection_document_version v
        where v.collection_id = ${set.collection_id}
          and v.from_edition <= ${Number(set.base_edition)}
          and (v.to_edition is null or v.to_edition > ${Number(set.base_edition)})
          and v.path in (${sql.join(
            wanted.map((p) => sql`${p}`),
            sql`, `,
          )})`);
        const ids = new Map(rows.map((r) => [r.path, r.document_id]));
        for (const h of baseHits) {
          const abs = ids.has(absolute(h.path)) ? absolute(h.path) : scope;
          const id = ids.get(abs);
          if (id !== undefined)
            hits.push({
              path: abs,
              documentId: id,
              revision: 0,
              matches: h.matches,
            });
        }
      }

      // Overlay matching, between statements, through the same worker.
      let remaining =
        limit - baseHits.reduce((n, h) => n + h.matches.length, 0);
      if (stop === undefined && remaining > 0 && working.length > 0) {
        const texts = new Map<string, string>();
        const digests = [...new Set(working.map((w) => w.digest))];
        for (let i = 0; i < digests.length && stop === undefined; i += 16) {
          await budget();
          const batch = digests.slice(i, i + 16);
          try {
            for (const [d, t] of await canceller.track(() =>
              readContentTexts(tx, storyId, batch),
            ))
              texts.set(d, t);
          } catch (error) {
            if (!(error instanceof ContentErasedError)) throw error;
            // An erased body is gone by design and matches nothing; the rest of the batch still does.
            for (const d of batch) {
              try {
                for (const [k, t] of await canceller.track(() =>
                  readContentTexts(tx, storyId, [d]),
                ))
                  texts.set(k, t);
              } catch (inner) {
                if (!(inner instanceof ContentErasedError)) throw inner;
              }
            }
          }
        }
        for (const w of working) {
          if (stop !== undefined || remaining <= 0) break;
          const text = texts.get(w.digest);
          if (text === undefined) continue;
          try {
            const out = await matcher.matchBody(text, {
              maxTotalMatches: remaining,
              contextLines: request.contextLines,
            });
            if (out.matches.length > 0) {
              matched.set(w.path, out.matches);
              remaining -= out.matches.length;
            }
          } catch (error) {
            const reason = stopOf(error);
            if (reason === undefined) throw error;
            stop = reason;
          }
        }
      }
      const info = new Map(working.map((w) => [w.path, w]));
      for (const [path, matches] of matched) {
        const w = info.get(path)!;
        hits.push({
          path,
          documentId: w.document_id,
          revision: Number(w.revision),
          matches,
        });
      }
    });
  } catch (error) {
    if (errorCode(error) !== QUERY_CANCELED) throw error;
    stop = signal.aborted ? 'aborted' : 'deadline';
  } finally {
    await canceller.settle();
  }
  return { hits, stop };
}

/** Mount-relative search root of a model path ('' for none), or undefined for a path no document can have. */
export const grepRoot = (path: string | undefined): string | undefined =>
  toWorkingPath(path ?? '');
