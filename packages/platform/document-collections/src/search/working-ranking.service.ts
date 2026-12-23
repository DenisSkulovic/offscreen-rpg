import type { Tx } from '@offscreen/db';
import { localizeLine, validateQuery } from './query.rules.js';
import { compareRanked } from './ranked-hits.rules.js';
import { workingChunkRows } from './ranking-bounds.rules.js';
import { buildWorkingStatement } from './search-statement.mapper.js';
import type { RankedChunkRow, SearchRepository } from './search.repository.js';
import type {
  RankedWorkingBody,
  RankWorkingResult,
  WorkingBody,
} from './search.types.js';

/** Ranks text that is not in the index: on-demand editions and Story Play working text. */
export class WorkingRankingService {
  constructor(private readonly search: Pick<SearchRepository, 'rankChunks'>) {}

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

  private locate(
    row: RankedChunkRow,
    chunked: ReadonlyMap<string, string[]>,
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
