import type { Tx } from '@offscreen/db';
import type { BodyReadService } from '../bodies/body-read.service.js';
import type { EditionRef } from '../editions/edition.types.js';
import { orderHits } from './ranked-hits.rules.js';
import {
  MAX_WORKING_BODIES,
  rankingBatches,
  rankingPrefix,
} from './ranking-bounds.rules.js';
import { buildOnDemandSelection } from './search-statement.mapper.js';
import type { OnDemandRow, SearchRepository } from './search.repository.js';
import type { SearchPlan } from './search-plan.rules.js';
import type { FoundHits } from './search.types.js';
import type { WorkingRankingService } from './working-ranking.service.js';

type Candidate = OnDemandRow & { readonly byteLength: number };

const OUT_OF_TIME: FoundHits = { items: [], keys: [], incomplete: true };

/** One on-demand search: what is asked and the absolute `performance.now()` it must end by. */
export interface OnDemandSearch {
  readonly scope: EditionRef;
  readonly query: string;
  readonly plan: SearchPlan;
  readonly deadline: number;
}

/**
 * Ranked content search over an edition whose text is not indexed (STOR-INV-1 §7.1). The
 * in-scope bodies, taken as the deterministic path-ordered prefix within the 500-body and
 * 64 MiB working bounds, are decoded and ranked with the per-chunk expression of
 * indexed search; nothing is persisted. Any truncation, and the wall-clock deadline, set
 * `incomplete`. Every page ranks the same prefix, so `incomplete` repeats on every page.
 */
export class OnDemandSearchService {
  constructor(
    private readonly search: Pick<
      SearchRepository,
      'findOnDemand' | 'setStatementTimeout'
    >,
    private readonly bodies: Pick<BodyReadService, 'readBodies'>,
    private readonly ranking: WorkingRankingService,
  ) {}

  async find(tx: Tx, request: OnDemandSearch): Promise<FoundHits> {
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
    return { ...(await this.rank(tx, request, prefix, texts)), incomplete };
  }

  private async selectCandidates(tx: Tx, { scope, plan }: OnDemandSearch) {
    const rows = await this.search.findOnDemand(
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
      for (const [textId, text] of await this.bodies.readBodies(
        tx,
        scope.collectionId,
        textIds,
      )) {
        texts.set(textId, text);
      }
    }
    return texts;
  }

  private async rank(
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
    const ranked = await this.ranking.rankWorkingBodies(tx, bodies, query);
    if (ranked.kind !== 'ok') {
      throw new Error(`on-demand ranking refused: ${ranked.kind}`);
    }
    const ordered = orderHits(
      ranked.ranked,
      prefix,
      plan.after,
      plan.limit + 1,
    );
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
    };
  }
}
