import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { buildOnDemandPageQuery, buildPageQuery } from './grep-page.mapper.js';
import type { PageQuery } from './grep.types.js';

/** Executes the page statements of grep. */
export class GrepPageRepository {
  /** Bounds the statements that follow in the transaction. */
  async setStatementTimeout(page: Tx, ms: number): Promise<void> {
    await page.execute(
      sql`select set_config('statement_timeout', ${String(ms)}, true)`,
    );
  }

  findIndexed(page: Tx, q: PageQuery) {
    return buildPageQuery(page, q);
  }

  findOnDemand(page: Tx, q: PageQuery) {
    return buildOnDemandPageQuery(page, q);
  }
}
