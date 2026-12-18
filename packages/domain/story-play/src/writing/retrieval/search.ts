import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { CorruptContentError } from '@offscreen/text-versioning';
import {
  MAX_WORKING_BODIES,
  rankingPrefix,
  rankWorkingBodies,
  readVersionMetadata,
  searchDocumentsAt,
  type EditionRef,
  type SearchItem,
  type SearchResult,
} from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db, Tx } from '@offscreen/db';
import type { Fence, FenceIdentity } from '../attempts/fence.js';
import { contentTextOf, readContentTexts } from '../../content/read.js';
import { titleOf } from '../../publication/prepare.js';
import {
  storyPlayContent,
  storyPlayWorkingRevision,
  workingFile,
  workingSet,
} from '../../db/tables/index.js';
import type { ServedObservation } from '../tool-effects/records.js';
import { refuseRead, settleRead } from '../tool-effects/settle-read.js';
import { GREP_DEADLINE_MS, snapshotChecks } from './grep.js';
import { discardRevisions } from '../../workspace/views.js';
import { WRITER_POLICY } from '../policy.js';
import type { ResearchHost } from '../tools/research.js';

const QUERY_CANCELED = '57014';
const SERIALIZATION_FAILURE = '40001';

/** The `search_documents` output contract. */
export const searchOutputSchema = z.object({
  items: z.array(
    z.object({
      documentId: z.string(),
      versionId: z.string(),
      path: z.string(),
      line: z.number().nullable(),
    }),
  ),
  nextCursor: z.string().optional(),
  incomplete: z.boolean().optional(),
});
export type SearchOutput = z.infer<typeof searchOutputSchema>;

/** Live working documents ranked against the query, `incomplete` when a bound or the deadline cut them. */
export interface WorkingRank {
  readonly items: readonly (SearchItem & {
    readonly score: number;
    /** The working revision the item came from, and the content when its body was ranked. */
    readonly source?: { readonly revision: number; readonly digest?: string };
  })[];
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
  /** The live working candidates; must return when `deadlineAt` (performance.now) passes. */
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

/** Masked base results plus the matching working documents, one deadline. Later pages are base only. */
export async function overlaySearch(
  parts: OverlaySearchParts,
): Promise<SearchResult> {
  const deadlineAt = parts.deadlineAt ?? performance.now() + GREP_DEADLINE_MS;
  const remaining = (): number => remainingMs(deadlineAt);
  if (((): boolean => parts.signal.aborted)()) {
    return { kind: 'ok', items: [], incomplete: true };
  }
  const base = await parts.base(remaining());
  if (base.kind !== 'ok' || parts.query.cursor !== undefined) {
    return base;
  }
  const working: WorkingRank =
    ((): boolean => parts.signal.aborted)() || performance.now() >= deadlineAt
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
    if (e.code === code) {
      return true;
    }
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

/** Live candidate files in path order with their stored body sizes, at most one past the bound. */
async function liveCandidates(tx: Tx, o: RankLiveWorkingOptions) {
  const rows = await tx
    .select({
      documentId: workingFile.documentId,
      path: workingFile.path,
      revision: workingFile.revision,
      digest: storyPlayWorkingRevision.contentDigest,
      byteLength: storyPlayContent.byteLength,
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
    .leftJoin(
      storyPlayContent,
      and(
        eq(storyPlayContent.storyId, o.storyId),
        eq(storyPlayContent.digest, storyPlayWorkingRevision.contentDigest),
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
  return rows.map((r) => {
    // A live revision always names a content row of this story.
    if (r.digest === null || r.byteLength === null) {
      throw new CorruptContentError('content row is missing');
    }
    return { ...r, digest: r.digest, byteLength: r.byteLength };
  });
}

const DECODE_BATCH = 16;

/**
 * The prefix's bodies, each digest decoded once in bounded batches; undefined once the call is
 * aborted or its deadline passes. Missing or corrupt content throws.
 */
async function decodeBodies(
  tx: Tx,
  o: RankLiveWorkingOptions,
  prefix: readonly { readonly documentId: string; readonly digest: string }[],
): Promise<{ id: string; text: string }[] | undefined> {
  const digests = [...new Set(prefix.map((r) => r.digest))];
  const texts = new Map<string, string>();
  for (let i = 0; i < digests.length; i += DECODE_BATCH) {
    if (o.signal.aborted || performance.now() >= o.deadlineAt) {
      return undefined;
    }
    await boundStatements(tx, o.deadlineAt);
    const batch = digests.slice(i, i + DECODE_BATCH);
    const decoded = await readContentTexts(tx, o.storyId, batch);
    for (const digest of batch) {
      const text = decoded.get(digest);
      if (text === undefined) {
        throw new CorruptContentError('content row is missing');
      }
      texts.set(digest, text);
    }
  }
  // Every prefix digest was set above, or the call threw.
  return prefix.map((r) => ({
    id: r.documentId,
    text: contentTextOf(texts, r.digest),
  }));
}

/**
 * Live candidate bodies of the working set, ranked with the base search's per-chunk expression,
 * read from the caller's snapshot. The ranked prefix (path order, within the body and byte
 * bounds) is chosen from stored sizes; only its bodies are decoded. A savepoint holds every
 * statement: one cancelled at the deadline loses only this part, and the snapshot transaction
 * stays usable.
 */
export async function rankLiveWorking(
  o: RankLiveWorkingOptions,
): Promise<WorkingRank> {
  const none: WorkingRank = { items: [], incomplete: true };
  try {
    return await o.tx.transaction(async (tx: Tx): Promise<WorkingRank> => {
      await boundStatements(tx, o.deadlineAt);
      const { prefix, incomplete } = rankingPrefix(await liveCandidates(tx, o));
      if (prefix.length === 0) {
        return { items: [], incomplete };
      }
      const bodies = await decodeBodies(tx, o, prefix);
      if (
        bodies === undefined ||
        o.signal.aborted ||
        performance.now() >= o.deadlineAt
      ) {
        return none;
      }
      await boundStatements(tx, o.deadlineAt);
      const ranked = await rankWorkingBodies(tx, bodies, o.query);
      if (ranked.kind !== 'ok') {
        return none;
      }
      const byId = new Map(prefix.map((r) => [r.documentId, r]));
      return {
        incomplete,
        items: ranked.ranked.flatMap((hit) => {
          const row = byId.get(hit.id);
          return row === undefined
            ? []
            : [
                {
                  documentId: row.documentId,
                  versionId: `working:${String(row.revision)}`,
                  path: row.path,
                  line: hit.line,
                  score: hit.score,
                  source: {
                    revision: row.revision,
                    digest: row.digest,
                  },
                },
              ];
        }),
      };
    });
  } catch (error) {
    if (isCanceled(error)) {
      return none;
    }
    throw error;
  }
}

/**
 * Each live candidate file with the metadata it would be searched by: its path, and the pinned
 * title and labels of its base version read at the set's own base edition, or, for a new
 * document, the title publication would give it.
 */
async function liveMetadata(tx: Tx, setId: string) {
  const [set] = await tx
    .select({
      collectionId: workingSet.collectionId,
      baseEdition: workingSet.baseEdition,
    })
    .from(workingSet)
    .where(eq(workingSet.id, setId));
  if (set === undefined) {
    throw new AuthorityDenied();
  }
  const files = await tx
    .select({
      documentId: workingFile.documentId,
      path: workingFile.path,
      revision: workingFile.revision,
      baseVersionId: workingFile.baseVersionId,
    })
    .from(workingFile)
    .where(
      and(
        eq(workingFile.workingSetId, setId),
        eq(workingFile.area, 'candidate'),
        eq(workingFile.state, 'live'),
      ),
    );
  const pinned = await readVersionMetadata(
    tx,
    { collectionId: set.collectionId, edition: set.baseEdition },
    files.flatMap(({ documentId, baseVersionId }) =>
      baseVersionId === null ? [] : [{ documentId, versionId: baseVersionId }],
    ),
  );
  return files.map((file) => {
    if (file.baseVersionId === null) {
      return { ...file, fields: [file.path, titleOf(file.path)] };
    }
    const base = pinned.get(file.documentId);
    // A recorded base that is not this document's version at the set's own base edition is
    // an integrity failure: nothing is derived in its place.
    if (base?.versionId !== file.baseVersionId) {
      throw new LocalToolRefusal('failed', 'corrupt');
    }
    return { ...file, fields: [file.path, base.title, ...base.labels] };
  });
}

/**
 * Live candidate documents whose path, title or a label contains the query, case-sensitively
 * and literally, as the base metadata search matches. No body is read.
 */
export async function matchLiveMetadata(o: {
  readonly tx: Tx;
  readonly setId: string;
  readonly query: string;
  readonly deadlineAt: number;
}): Promise<WorkingRank> {
  try {
    return await o.tx.transaction(async (tx: Tx): Promise<WorkingRank> => {
      await boundStatements(tx, o.deadlineAt);
      const files = await liveMetadata(tx, o.setId);
      return {
        incomplete: false,
        items: files
          .filter((file) => file.fields.some((text) => text.includes(o.query)))
          .map((file) => ({
            documentId: file.documentId,
            versionId: `working:${String(file.revision)}`,
            path: file.path,
            line: null,
            score: 0,
            source: { revision: file.revision },
          })),
      };
    });
  } catch (error) {
    if (isCanceled(error)) {
      return { items: [], incomplete: true };
    }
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
  if (set?.attemptId !== attemptId || set.status !== 'open') {
    throw new AuthorityDenied();
  }
}

/** One search's result with what it discloses, from one snapshot; nothing is recorded. */
export interface OverlaySearchRead {
  readonly result: SearchResult;
  readonly served: readonly ServedObservation[];
  readonly sources: readonly string[];
}

/** A served observation per result item: working revision, or the base document's token. */
function disclosed(
  result: SearchResult,
  working: WorkingRank['items'],
  discarded: ReadonlyMap<string, number>,
): OverlaySearchRead {
  const items = result.kind === 'ok' ? result.items : [];
  const ranked = new Map(
    working.map((item) => [item.documentId, item.source] as const),
  );
  const sources: string[] = [];
  const served = items.map(({ documentId }) => {
    const source = ranked.get(documentId);
    if (source?.digest !== undefined) {
      sources.push(source.digest);
    }
    return {
      scope: 'working:candidate',
      document_id: documentId,
      revision: source?.revision ?? discarded.get(documentId) ?? 0,
    };
  });
  return { result, served, sources };
}

/**
 * The `search_documents` read over the working overlay (WVW-07 CHANGE "Read fence"): one
 * `REPEATABLE READ` transaction holds the lock-free authority and set checks, the masked ids,
 * the base search and the working ranking, so base and overlay are the same state. One retry on
 * 40001 while opening. It takes no row lock; `createSettledSearch` records the effect.
 */
export function createOverlaySearch(
  o: OverlaySearchHostOptions,
): (
  query: OverlaySearchParts['query'],
  signal: AbortSignal,
) => Promise<OverlaySearchRead> {
  return async (query, signal) => {
    const deadlineAt = performance.now() + (o.deadlineMs ?? GREP_DEADLINE_MS);
    for (let attempt = 0; ; attempt += 1) {
      let opened = false as boolean; // set in the callback, unseen by narrowing
      try {
        return await o.db.transaction(
          async (tx) => {
            await boundStatements(tx, deadlineAt);
            await snapshotChecks(tx, o.identity);
            await boundStatements(tx, deadlineAt);
            await requireOpenSet(tx, o.setId, o.identity.attemptId);
            opened = true;
            await boundStatements(tx, deadlineAt);
            const masked = await o.maskedIds(tx);
            await boundStatements(tx, deadlineAt);
            const discarded = await discardRevisions(tx, o.setId);
            let ranked: WorkingRank['items'] = [];
            const result = await overlaySearch({
              query,
              signal,
              deadlineAt,
              base: (budgetMs) =>
                searchDocumentsAt(tx, o.edition, {
                  ...query,
                  maskedDocumentIds: masked,
                  statementTimeoutMs: budgetMs,
                }),
              working: async (until) => {
                const live = {
                  tx,
                  setId: o.setId,
                  query: query.query,
                  deadlineAt: until,
                };
                const rank =
                  query.mode === 'metadata'
                    ? await matchLiveMetadata(live)
                    : await rankLiveWorking({
                        ...live,
                        storyId: o.identity.storyId,
                        signal,
                      });
                ranked = rank.items;
                return rank;
              },
            });
            return disclosed(result, ranked, discarded);
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
      } catch (error) {
        if (!opened && attempt === 0 && hasCode(error, SERIALIZATION_FAILURE)) {
          continue;
        }
        // A statement outside the savepoints met the deadline: bounded, never a silent miss.
        if (isCanceled(error)) {
          return {
            result: { kind: 'ok', items: [], incomplete: true },
            served: [],
            sources: [],
          };
        }
        throw error;
      }
    }
  };
}

/** The model-facing search: the snapshot read, settled as one effect before it returns. */
export function createSettledSearch(
  o: OverlaySearchHostOptions & { readonly fence: Fence },
): ResearchHost['search'] {
  const read = createOverlaySearch(o);
  return async (query, signal, invocation) => {
    const effect = {
      db: o.db,
      storyId: o.identity.storyId,
      fence: o.fence,
      invocation,
      signal,
    };
    let found: OverlaySearchRead;
    try {
      found = await read(query, signal);
    } catch (error) {
      return refuseRead(effect, error);
    }
    const { result } = found;
    if (result.kind !== 'ok') {
      return refuseRead(
        effect,
        new LocalToolRefusal('recoverable', result.kind),
      );
    }
    return settleRead<SearchOutput>(
      effect,
      {
        schema: searchOutputSchema,
        maxBytes: WRITER_POLICY.toolOutputBytes.search_documents,
      },
      {
        output: {
          items: result.items.map((i) => ({
            documentId: i.documentId,
            versionId: i.versionId,
            path: i.path,
            line: i.line,
          })),
          ...(result.nextCursor === undefined
            ? {}
            : { nextCursor: result.nextCursor }),
          ...(result.incomplete === undefined ? {} : { incomplete: true }),
        },
        served: found.served,
        sources: found.sources,
      },
      { items: [], incomplete: true },
    );
  };
}
