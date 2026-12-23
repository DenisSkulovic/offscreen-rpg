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

  async findIndexed(page: Tx, q: PageQuery) {
    return await buildPageQuery(page, q);
  }

  async findOnDemand(page: Tx, q: PageQuery) {
    return await buildOnDemandPageQuery(page, q);
  }
}
