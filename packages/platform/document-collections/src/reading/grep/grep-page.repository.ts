import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { buildOnDemandPageQuery, buildPageQuery } from './grep-page.mapper.js';
import type { IndexedPageRow, PageQuery, StoredPageRow } from './grep.types.js';

/** Executes the page statements of grep. */
export class GrepPageRepository {
  /** Bounds the statements that follow in the transaction. */
  async setStatementTimeout(page: Tx, ms: number): Promise<void> {
    await page.execute(sql`
      SELECT
        set_config(
          'statement_timeout',
          ${String(ms)},
          TRUE
        )
    `);
  }

  async listIndexed(page: Tx, q: PageQuery): Promise<IndexedPageRow[]> {
    return await buildPageQuery(page, q);
  }

  async listOnDemand(page: Tx, q: PageQuery): Promise<StoredPageRow[]> {
    return await buildOnDemandPageQuery(page, q);
  }
}
