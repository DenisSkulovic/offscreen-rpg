import type { Db } from '@offscreen/db';
import type { EditionRef } from '../editions/edition.types.js';
import { retryOnSerializationFailure } from '../operations.js';
import { planSearch } from './search-plan.rules.js';
import type { SearchInput, SearchResult } from './search.types.js';
import type { SnapshotSearchService } from './snapshot-search.service.js';

/** Ranked search that admits its reader and owns its repeatable-read transaction. */
export class SearchService {
  constructor(
    private readonly db: Db,
    private readonly snapshots: Pick<SnapshotSearchService, 'rankInSnapshot'>,
  ) {}

  async searchDocuments(
    scope: EditionRef,
    input: SearchInput,
  ): Promise<SearchResult> {
    const planned = planSearch(scope, input);
    if ('refused' in planned) {
      return planned.refused;
    }
    const startedAt = performance.now();
    return retryOnSerializationFailure(() =>
      this.db.transaction(
        async (tx): Promise<SearchResult> => {
          await input.authorize(tx);
          return this.snapshots.rankInSnapshot(tx, {
            scope,
            input,
            plan: planned.plan,
            startedAt,
          });
        },
        { isolationLevel: 'repeatable read' },
      ),
    );
  }
}
