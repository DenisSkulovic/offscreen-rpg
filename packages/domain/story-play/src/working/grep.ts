import {
  FilesystemError,
  UnsupportedGrepPatternError,
} from '@mastra/core/workspace';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  boundedMatch,
  grepEdition,
  type BoundedMatcher,
  type BoundedMatchStop,
  type Db,
  type EditionRef,
  type GrepEditionResult,
  type Tx,
} from '@offscreen/document-collections';
import { AuthorityDenied, readCurrentParticipant } from '@offscreen/stories';
import type { Fence, FenceIdentity } from '../attempts/fence.js';
import { readUnerasedTexts } from '../content/content.js';
import type { Invocation, ServedObservation } from '../effects/effects.js';
import { refuseRead, settleRead } from '../effects/settle-read.js';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables.js';
import { discardRevisions, toWorkingPath, type WorkingArea } from './views.js';

/** One aggregate operation deadline (semaphore wait, SQL pages, decoding, overlay, matching). */
export const GREP_DEADLINE_MS = 5000;
export const MAX_GREP_RESULTS = 1000;
/** Serialized result budget; a larger result is cut and reported as `result-limit`. */
export const MAX_GREP_OUTPUT_BYTES = 60 * 1024;
/** The `grep` tool's output bound. */
export const GREP_TOOL_OUTPUT_BYTES = 64 * 1024;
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

export const grepOutputSchema = z.object({
  matches: z.array(
    z.object({
      path: z.string(),
      line: z.number(),
      column: z.number(),
      text: z.string(),
      before: z.array(z.string()).optional(),
      after: z.array(z.string()).optional(),
    }),
  ),
  incomplete: z
    .enum(['deadline', 'aborted', 'resource', 'scan-limit', 'result-limit'])
    .nullable(),
});

/** The model sent a pattern or path this mount refuses. Recoverable, known-no-effect. */
export class GrepRefusal extends FilesystemError {
  constructor(code: 'unsupported-pattern' | 'pattern-too-long', path: string) {
    super(code, code, path);
    this.name = 'GrepRefusal';
  }
}

type Stop = BoundedMatchStop | 'scan-limit';
type LineMatch = Omit<GrepMatch, 'path'>;

/** One document's candidate matches with the exact source they were read from. */
export interface GrepHit {
  /** Mount-relative. */
  readonly path: string;
  readonly source: ServedObservation;
  /** Set when the body is Story Play content. */
  readonly contentDigest?: string;
  readonly matches: readonly LineMatch[];
}

/** What one mount scans with: a savepoint of the aggregate snapshot and its shared bounds. */
export interface GrepScan {
  readonly tx: Tx;
  /** `path` is the mount-relative search root. */
  readonly request: GrepRequest;
  /** Matching lines each source may return: one over `maxResults`. */
  readonly limit: number;
  readonly matcher: BoundedMatcher;
  readonly deadlineAt: number;
  readonly signal: AbortSignal;
  /** Sets the statement timeout to the remaining time. */
  readonly budget: () => Promise<void>;
  /** Runs statements under abort cancellation. */
  readonly track: <T>(run: () => Promise<T>) => Promise<T>;
  readonly add: (hit: GrepHit) => void;
  readonly stop: (reason: Stop) => void;
}

/** A candidate producer of one mount. It records no effect. */
export interface GrepMount {
  /** Model path of the mount (`/story`), put before every hit path. */
  readonly prefix: string;
  readonly scan: (scan: GrepScan) => Promise<void>;
}

export interface GrepHost extends FenceIdentity {
  readonly db: Db;
  /** The locking write-side fence, used once in the final effect transaction. */
  readonly fence: Fence;
  readonly invocation: Invocation;
  readonly signal: AbortSignal;
  readonly deadlineMs?: number;
}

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

/** Serialized bytes of a result with no matches and the longest `incomplete` value. */
const ENVELOPE_BYTES = Buffer.byteLength(
  JSON.stringify({ matches: [], incomplete: 'result-limit' }),
);

/**
 * Orders every source's candidates by path (`C`) then line and cuts once, at `maxResults`
 * matching lines or the serialized byte budget. `docs` are the hits with a retained line. Pure.
 */
export function mergeHits(
  hits: readonly GrepHit[],
  maxResults: number,
  maxBytes: number = MAX_GREP_OUTPUT_BYTES,
): { matches: GrepMatch[]; docs: GrepHit[]; truncated: boolean } {
  const candidates = hits
    .flatMap((hit) => hit.matches.map((match) => ({ hit, match })))
    .sort(
      (a, b) =>
        compareC(a.hit.path, b.hit.path) ||
        a.match.line - b.match.line ||
        a.match.column - b.match.column ||
        compareC(a.hit.source.document_id, b.hit.source.document_id),
    );
  const matches: GrepMatch[] = [];
  const docs = new Set<GrepHit>();
  let bytes = ENVELOPE_BYTES;
  for (const { hit, match } of candidates) {
    const entry: GrepMatch = { path: hit.path, ...match };
    const size = Buffer.byteLength(JSON.stringify(entry)) + 1; // the separator
    if (matches.length >= maxResults || bytes + size > maxBytes)
      return { matches, docs: [...docs], truncated: true };
    bytes += size;
    matches.push(entry);
    docs.add(hit);
  }
  return { matches, docs: [...docs], truncated: false };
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

/**
 * Every selected mount's candidates from one `REPEATABLE READ` read transaction with
 * lock-free authority checks (one retry on 40001 while opening), matched between statements
 * in one bounded worker, under one deadline, the in-flight query cancelled on abort.
 */
async function collectHits(
  host: GrepHost,
  mounts: readonly GrepMount[],
  request: GrepRequest,
): Promise<{ hits: GrepHit[]; stop: Stop | undefined }> {
  const { db, signal } = host;
  const deadlineAt = performance.now() + (host.deadlineMs ?? GREP_DEADLINE_MS);
  const hits: GrepHit[] = [];
  let stop: Stop | undefined;
  const halt = (reason: Stop): void => {
    stop ??= reason;
  };
  const timedOut = (): Stop => (signal.aborted ? 'aborted' : 'deadline');
  const expired = (): boolean =>
    signal.aborted || performance.now() >= deadlineAt;
  const bound = async (tx: Tx): Promise<void> => {
    const remaining = deadlineAt - performance.now();
    if (remaining <= 0)
      throw Object.assign(new Error('deadline'), { code: QUERY_CANCELED });
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(remaining)))}, true)`,
    );
  };
  if (expired()) return { hits, stop: timedOut() };

  let matcher: BoundedMatcher;
  try {
    matcher = await boundedMatch({
      source: request.pattern,
      flags: request.caseSensitive ? 'g' : 'gi',
      deadlineAt,
      signal,
    });
  } catch (error) {
    const reason = stopOf(error);
    if (reason === undefined) throw error;
    return { hits, stop: reason };
  }

  const scanMounts = async (snapshot: Tx): Promise<void> => {
    const { rows } = await snapshot.execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    );
    const canceller = statementCanceller(
      () => db.execute(sql`select pg_cancel_backend(${rows[0]?.pid})`),
      signal,
    );
    try {
      for (const mount of mounts) {
        if (expired()) {
          halt(timedOut());
          break;
        }
        try {
          // A savepoint per mount: a cancelled statement (deadline or abort) loses only the
          // rest of that mount, and the snapshot transaction stays usable.
          await snapshot.transaction((tx) =>
            mount.scan({
              tx,
              request,
              limit: request.maxResults + 1,
              matcher,
              deadlineAt,
              signal,
              budget: () => canceller.track(() => bound(tx)),
              track: (run) => canceller.track(run),
              add: (hit) =>
                hits.push(
                  mount.prefix === ''
                    ? hit
                    : { ...hit, path: `${mount.prefix}/${hit.path}` },
                ),
              stop: halt,
            }),
          );
        } catch (error) {
          if (errorCode(error) !== QUERY_CANCELED) throw error;
          halt(timedOut());
        }
      }
    } finally {
      await canceller.settle();
    }
  };

  try {
    for (let attempt = 0; ; attempt += 1) {
      let opened = false;
      try {
        await db.transaction(
          async (tx) => {
            await bound(tx);
            await snapshotChecks(tx, host);
            opened = true;
            await scanMounts(tx);
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
        break;
      } catch (error) {
        if (
          !opened &&
          attempt === 0 &&
          errorCode(error) === SERIALIZATION_FAILURE
        )
          continue;
        if (errorCode(error) !== QUERY_CANCELED) throw error;
        halt(timedOut());
        break;
      }
    }
  } finally {
    await matcher.close();
  }
  return { hits, stop };
}

/**
 * The one grep operation (WVW-07 CHANGE "Search and grep over the overlay"; README "Grep
 * safety"): the mounts' candidates from one snapshot, merged and bounded once, then settled
 * as one effect before anything returns. A failing mount discards every candidate.
 */
export async function grepSnapshot(
  host: GrepHost,
  mounts: readonly GrepMount[],
  request: GrepRequest,
): Promise<GrepOutput> {
  if (request.pattern.length > 1000)
    return refuseRead(host, new GrepRefusal('pattern-too-long', request.path));
  try {
    new RegExp(request.pattern, request.caseSensitive ? 'g' : 'gi');
  } catch {
    return refuseRead(
      host,
      new GrepRefusal('unsupported-pattern', request.path),
    );
  }
  let found: Awaited<ReturnType<typeof collectHits>>;
  try {
    found = await collectHits(host, mounts, request);
  } catch (error) {
    return refuseRead(host, error);
  }
  const merged = mergeHits(found.hits, request.maxResults);
  const output = await settleRead<GrepOutput>(
    host,
    { schema: grepOutputSchema, maxBytes: GREP_TOOL_OUTPUT_BYTES },
    {
      output: {
        matches: merged.matches,
        incomplete: found.stop ?? (merged.truncated ? 'result-limit' : null),
      },
      served: merged.docs.map((d) => d.source),
      sources: merged.docs.flatMap((d) =>
        d.contentDigest === undefined ? [] : [d.contentDigest],
      ),
    },
    { matches: [], incomplete: 'aborted' },
  );
  if (output.matches.length > 0)
    for (const { source } of merged.docs)
      if (source.scope.startsWith('working:'))
        host.invocation.observe({
          kind: 'served',
          scope: source.scope,
          documentId: source.document_id,
          revision: source.revision,
        });
  return output;
}

/** Records an edition scan's incompleteness; a pattern the dialect refuses is a `GrepRefusal`. */
export async function editionCandidates(
  scan: GrepScan,
  edition: EditionRef,
  maskedDocumentIds: ReadonlySet<string>,
): Promise<GrepEditionResult['results']> {
  const { request } = scan;
  await scan.budget();
  try {
    const out = await scan.track(() =>
      grepEdition(scan.tx, edition, {
        pattern: request.pattern,
        path: request.path,
        caseSensitive: request.caseSensitive,
        maxTotalMatches: scan.limit,
        contextLines: request.contextLines,
        maskedDocumentIds,
        deadlineAt: scan.deadlineAt,
        signal: scan.signal,
        matcher: (text, bounds) => scan.matcher.matchBody(text, bounds),
      }),
    );
    if (out.incomplete === 'scan-bytes') scan.stop('scan-limit');
    else if (out.incomplete === 'statement-timeout') scan.stop('deadline');
    else if (out.incomplete !== undefined) scan.stop(out.incomplete);
    return out.results;
  } catch (error) {
    if (error instanceof UnsupportedGrepPatternError)
      throw new GrepRefusal('unsupported-pattern', request.path);
    throw error;
  }
}

/** Matches Story Play content bodies in the given order until the source's line limit. */
export async function matchContent<T extends { readonly digest: string }>(
  scan: GrepScan,
  storyId: string,
  documents: readonly T[],
  found: (document: T, matches: readonly LineMatch[]) => void,
): Promise<void> {
  const texts = new Map<string, string>();
  const digests = [...new Set(documents.map((d) => d.digest))];
  for (let i = 0; i < digests.length; i += 16) {
    await scan.budget();
    for (const [d, t] of await scan.track(() =>
      readUnerasedTexts(scan.tx, storyId, digests.slice(i, i + 16)),
    ))
      texts.set(d, t);
  }
  let remaining = scan.limit;
  for (const document of documents) {
    if (remaining <= 0) break;
    const text = texts.get(document.digest);
    if (text === undefined) continue;
    try {
      const out = await scan.matcher.matchBody(text, {
        maxTotalMatches: remaining,
        contextLines: scan.request.contextLines,
      });
      if (out.matches.length > 0) {
        found(document, out.matches as LineMatch[]);
        remaining -= out.matches.length;
      }
    } catch (error) {
      const reason = stopOf(error);
      if (reason === undefined) throw error;
      scan.stop(reason);
      break;
    }
  }
}

/**
 * One working area: for the candidate area the identity-masked base edition and the live
 * working bodies, each source under its own line limit.
 */
export function workingGrepMount(options: {
  readonly prefix: string;
  readonly storyId: string;
  readonly attemptId: string;
  readonly setId: string;
  readonly area: WorkingArea;
}): GrepMount {
  const { storyId, attemptId, setId, area } = options;
  const effectScope = `working:${area}`;
  return {
    prefix: options.prefix,
    async scan(scan) {
      const root = scan.request.path;
      const exec = <R extends Record<string, unknown>>(query: SQL) =>
        scan.track(() => scan.tx.execute<R>(query));
      await scan.budget();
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
        set.attempt_id !== attemptId ||
        set.status !== 'open'
      )
        throw new AuthorityDenied();

      if (area === 'candidate') {
        // Candidate overlay: identity masking (a discarded base document shows its base again,
        // with the discard revision as its token).
        await scan.budget();
        const { rows } = await exec<{ document_id: string }>(sql`
          select document_id from working_file
          where working_set_id = ${setId} and state in ('live', 'removed')`);
        await scan.budget();
        const discarded = await scan.track(() =>
          discardRevisions(scan.tx, setId),
        );
        for (const r of await editionCandidates(
          scan,
          {
            collectionId: set.collection_id,
            edition: Number(set.base_edition),
          },
          new Set(rows.map((row) => row.document_id)),
        ))
          scan.add({
            path: r.documentPath,
            source: {
              scope: effectScope,
              document_id: r.documentId,
              revision: discarded.get(r.documentId) ?? 0,
            },
            matches: r.matches as LineMatch[],
          });
      }

      await scan.budget();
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
          and (${root} = '' or f.path = ${root} or starts_with(f.path, ${`${root}/`}))
        order by f.path collate "C"`);
      await matchContent(scan, storyId, working, (w, matches) =>
        scan.add({
          path: w.path,
          source: {
            scope: effectScope,
            document_id: w.document_id,
            revision: Number(w.revision),
          },
          contentDigest: w.digest,
          matches,
        }),
      );
    },
  };
}

export interface OverlayGrepOptions extends GrepHost {
  readonly setId: string;
  readonly area: WorkingArea;
}

/** Grep of one working area alone, with mount-relative result paths. */
export function overlayGrep(
  options: OverlayGrepOptions,
  request: GrepRequest,
): Promise<GrepOutput> {
  return grepSnapshot(
    options,
    [workingGrepMount({ ...options, prefix: '' })],
    request,
  );
}

/** Mount-relative search root of a model path ('' for none), or undefined for a path no document can have. */
export const grepRoot = (path: string | undefined): string | undefined =>
  toWorkingPath(path ?? '');
