import type { Tx } from '@offscreen/db';
import type { EditionRepository } from '../editions/edition.repository.js';
import type { EditionRef } from '../editions/edition.types.js';
import { NOT_AVAILABLE } from '../operations/operation.types.js';
import type { IndexedSearchService } from './indexed-search.service.js';
import type { OnDemandSearchService } from './on-demand-search.service.js';
import {
  planSearch,
  searchPage,
  type SearchPlan,
} from './search-plan.rules.js';
import type { SearchRepository } from './search.repository.js';
import type { FoundHits, SearchRequest, SearchResult } from './search.types.js';
import { isStatementTimeout } from './statement-timeout.rules.js';

/** One planned search and the `performance.now()` it started at. */
export interface PlannedSearch {
  readonly scope: EditionRef;
  readonly input: SearchRequest;
  readonly plan: SearchPlan;
  readonly startedAt: number;
}

/** Ranked search of one exact edition inside a repeatable-read snapshot. */
export class SnapshotSearchService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'isIndexed' | 'readIsolationLevel'
    >,
    private readonly search: Pick<SearchRepository, 'setStatementTimeout'>,
    private readonly indexed: IndexedSearchService,
    private readonly onDemand: OnDemandSearchService,
  ) {}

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
        `searchDocumentsAt requires a REPEATABLE READ transaction, found ${level ?? 'unknown'}`,
      );
    }
    return this.rankInSnapshot(tx, {
      scope,
      input,
      plan: planned.plan,
      startedAt,
    });
  }

  async rankInSnapshot(tx: Tx, search: PlannedSearch): Promise<SearchResult> {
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
        this.find(savepoint, search, indexed),
      );
      return searchPage(found, plan);
    } catch (error) {
      if (isStatementTimeout(error)) {
        return { kind: 'ok', items: [], incomplete: true };
      }
      throw error;
    }
  }

  private find(
    tx: Tx,
    { scope, input, plan, startedAt }: PlannedSearch,
    indexed: boolean,
  ): Promise<FoundHits> {
    const { query, mode } = input;
    if (mode === 'metadata') {
      return this.indexed.findMetadata(tx, scope, query, plan);
    }
    if (indexed) {
      return this.indexed.findContent(tx, scope, query, plan);
    }
    const deadline = startedAt + plan.timeoutMs;
    return this.onDemand.find(tx, { scope, query, plan, deadline });
  }
}
