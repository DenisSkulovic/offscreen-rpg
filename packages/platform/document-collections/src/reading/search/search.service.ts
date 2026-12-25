import { CorruptContentError } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import type { SnapshotService } from '../../operations/snapshot.service.js';
import { NOT_AVAILABLE } from '../../operations/operation.types.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type { EditionRef } from '../../versions/edition.types.js';
import { localizeLine, validateQuery } from './query.rules.js';
import { compareRanked, orderHits } from './ranked-hits.rules.js';
import {
  MAX_WORKING_BODIES,
  rankingBatches,
  rankingPrefix,
  workingChunkRows,
} from './ranking-bounds.rules.js';
import type { RankingPrefix } from './ranking-bounds.rules.js';
import {
  contentHits,
  metadataHits,
  onDemandHits,
} from './search-hits.mapper.js';
import { planSearch, searchPage } from './search-plan.rules.js';
import type { SearchPlan } from './search-plan.rules.js';
import {
  buildContentStatement,
  buildMetadataStatement,
  buildOnDemandSelection,
  buildWorkingStatement,
} from './search-statement.mapper.js';
import type { RankedChunkRow, SearchRepository } from './search.repository.js';
import type {
  OnDemandRow,
  FoundHits,
  RankedWorkingBody,
  RankWorkingResult,
  SearchInput,
  SearchRequest,
  SearchResult,
  WorkingBody,
} from './search.types.js';
import { isStatementTimeout } from '../../operations/statement-timeout.rules.js';

/** One planned search and the `performance.now()` it started at. */
export interface PlannedSearch {
  readonly scope: EditionRef;
  readonly input: SearchRequest;
  readonly plan: SearchPlan;
  readonly startedAt: number;
}

/** One on-demand search: what is asked and the absolute `performance.now()` it must end by. */
export interface OnDemandSearch {
  readonly scope: EditionRef;
  readonly query: string;
  readonly plan: SearchPlan;
  readonly deadline: number;
}

type Candidate = OnDemandRow & { readonly byteLength: number };

const OUT_OF_TIME: FoundHits = { items: [], keys: [], incomplete: true };

/**
 * Ranked search of one exact edition inside a repeatable-read snapshot, and the same ranking of
 * a consumer's working text. Content of an edition whose text is not indexed is ranked on demand:
 * the in-scope bodies, taken as the deterministic path-ordered prefix within
 * the 500-body and 64 MiB working bounds, are decoded and ranked with the per-chunk expression
 * of indexed search; nothing is persisted. Any truncation, and the wall-clock deadline, set
 * `incomplete`. Every page ranks the same prefix, so `incomplete` repeats on every page.
 */
export class SearchService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'isIndexed' | 'readIsolationLevel'
    >,
    private readonly search: SearchRepository,
    private readonly texts: Pick<DocumentTextService, 'readBodies'>,
    private readonly snapshots: Pick<SnapshotService, 'readSnapshot'>,
  ) {}

  /** Ranked search that admits its reader and owns its repeatable-read transaction. */
  async searchDocuments(
    db: Db,
    scope: EditionRef,
    input: SearchInput,
  ): Promise<SearchResult> {
    const planned = planSearch(scope, input);
    if ('refused' in planned) {
      return planned.refused;
    }
    const startedAt = performance.now();
    return await this.snapshots.readSnapshot(
      db,
      async (tx): Promise<SearchResult> => {
        await input.authorize(tx);
        return await this.rankInSnapshot(tx, {
          scope,
          input,
          plan: planned.plan,
          startedAt,
        });
      },
    );
  }

  /**
   * Search inside the caller's `REPEATABLE READ` transaction, for a caller that reads other
   * data from the same snapshot. The caller has authorized the read in that transaction.
   * It leaves `statement_timeout` set locally to the search budget.
   */
  async searchDocumentsAt(
    tx: Tx,
    scope: EditionRef,
    input: SearchRequest,
  ): Promise<SearchResult> {
    const startedAt = performance.now();
    const planned = planSearch(scope, input);
    if ('refused' in planned) {
      return planned.refused;
    }
    const level = await this.editions.readIsolationLevel(tx);
    if (level !== 'repeatable read') {
      throw new Error(
        `searchDocumentsAt requires a REPEATABLE READ transaction, found ${level}`,
      );
    }
    return await this.rankInSnapshot(tx, {
      scope,
      input,
      plan: planned.plan,
      startedAt,
    });
  }

  /**
   * Ranks with the per-chunk expression of indexed search and localizes the line in the best
   * chunk as that search does; no whole-body vector is built. Runs in the caller's
   * transaction. Callers merge the result with base results under (score desc, path C,
   * document id).
   */
  async rankWorkingBodies(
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
    const rows = await this.search.rankChunks(
      tx,
      buildWorkingStatement(prepared.rows, query),
    );
    const ranked = rows.map((row) => this.locate(row, prepared.chunks, query));
    return { kind: 'ok', ranked: ranked.sort(compareRanked) };
  }

  private async rankInSnapshot(
    tx: Tx,
    search: PlannedSearch,
  ): Promise<SearchResult> {
    const { scope, input, plan } = search;
    if (!(await this.editions.exists(tx, scope))) {
      return NOT_AVAILABLE;
    }
    const indexed =
      input.mode === 'metadata' || (await this.editions.isIndexed(tx, scope));
    await this.search.setStatementTimeout(tx, plan.timeoutMs);
    try {
      // A savepoint: a statement timeout aborts only the savepoint, so the
      // enclosing transaction still commits and the timeout is `incomplete`.
      const found = await tx.transaction((savepoint) =>
        this.findHits(savepoint, search, indexed),
      );
      return searchPage(found, plan);
    } catch (error) {
      if (isStatementTimeout(error)) {
        return { kind: 'ok', items: [], incomplete: true };
      }
      throw error;
    }
  }

  private async findHits(
    tx: Tx,
    { scope, input, plan, startedAt }: PlannedSearch,
    indexed: boolean,
  ): Promise<FoundHits> {
    const { query, mode } = input;
    if (mode === 'metadata') {
      return await this.findMetadata(tx, scope, query, plan);
    }
    if (indexed) {
      return await this.findContent(tx, scope, query, plan);
    }
    const deadline = startedAt + plan.timeoutMs;
    return await this.findOnDemand(tx, { scope, query, plan, deadline });
  }

  private async findContent(
    tx: Tx,
    scope: EditionRef,
    query: string,
    { masked, after, limit }: SearchPlan,
  ): Promise<FoundHits> {
    const rows = await this.search.listContent(
      tx,
      buildContentStatement(scope, query, {
        masked,
        after,
        fetch: limit + 1,
      }),
    );
    if (rows.some((row) => !row.verified)) {
      throw new CorruptContentError('search text does not match its body');
    }
    return contentHits(rows, query);
  }

  private async findMetadata(
    tx: Tx,
    scope: EditionRef,
    query: string,
    { masked, after, limit }: SearchPlan,
  ): Promise<FoundHits> {
    const rows = await this.search.listMetadata(
      tx,
      buildMetadataStatement(scope, query, {
        masked,
        after,
        fetch: limit + 1,
      }),
    );
    return metadataHits(rows);
  }

  private async findOnDemand(
    tx: Tx,
    request: OnDemandSearch,
  ): Promise<FoundHits> {
    const { prefix, incomplete } = await this.selectCandidates(tx, request);
    const texts = await this.decode(tx, request, prefix);
    if (texts === undefined) {
      return OUT_OF_TIME;
    }
    const remaining = request.deadline - performance.now();
    if (remaining <= 0) {
      return OUT_OF_TIME;
    }
    await this.search.setStatementTimeout(tx, remaining);
    return {
      ...(await this.rankPrefix(tx, request, prefix, texts)),
      incomplete,
    };
  }

  private async selectCandidates(
    tx: Tx,
    { scope, plan }: OnDemandSearch,
  ): Promise<RankingPrefix<Candidate>> {
    const rows = await this.search.listOnDemand(
      tx,
      buildOnDemandSelection(scope, plan.masked, MAX_WORKING_BODIES + 1),
    );
    return rankingPrefix(
      rows.map((row) => ({ ...row, byteLength: Number(row.byte_length) })),
    );
  }

  /** The candidates' texts, or undefined when the deadline passed between batches. */
  private async decode(
    tx: Tx,
    { scope, deadline }: OnDemandSearch,
    prefix: readonly Candidate[],
  ): Promise<Map<string, string> | undefined> {
    const texts = new Map<string, string>();
    for (const batch of rankingBatches(prefix)) {
      if (performance.now() >= deadline) {
        return undefined;
      }
      const textIds = batch.map((row) => row.text_id);
      for (const [textId, text] of await this.texts.readBodies(
        tx,
        scope.collectionId,
        textIds,
      )) {
        texts.set(textId, text);
      }
    }
    return texts;
  }

  private async rankPrefix(
    tx: Tx,
    { query, plan }: OnDemandSearch,
    prefix: readonly Candidate[],
    texts: ReadonlyMap<string, string>,
  ): Promise<Pick<FoundHits, 'items' | 'keys'>> {
    const bodies = prefix.map((row) => {
      // A body's absence is a failure, never an empty text.
      const text = texts.get(row.text_id);
      if (text === undefined) {
        throw new Error('document text is missing');
      }
      return { id: row.document_id, text };
    });
    const ranked = await this.rankWorkingBodies(tx, bodies, query);
    if (ranked.kind !== 'ok') {
      throw new Error(`on-demand ranking refused: ${ranked.kind}`);
    }
    const ordered = orderHits(
      ranked.ranked,
      prefix,
      plan.after,
      plan.limit + 1,
    );
    return onDemandHits(ordered);
  }

  private locate(
    row: RankedChunkRow,
    chunked: ReadonlyMap<string, readonly string[]>,
    query: string,
  ): RankedWorkingBody {
    const chunks = chunked.get(row.id) ?? [];
    const best = row.best_chunk;
    const linesBefore = chunks
      .slice(0, best)
      .reduce((count, chunk) => count + chunk.split('\n').length - 1, 0);
    return {
      id: row.id,
      score: Number(row.score),
      line: localizeLine(query, chunks[best] ?? null, linesBefore),
    };
  }
}
