import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ContentRow, MetadataRow, OnDemandRow } from './search.types.js';

export interface RankedChunkRow extends Record<string, unknown> {
  readonly id: string;
  readonly score: string;
  readonly best_chunk: number;
}

/** Executes the search statements of `search-statement.mapper.ts`. */
export class SearchRepository {
  /** Bounds the statements that follow in the transaction. */
  async setStatementTimeout(tx: Tx, ms: number): Promise<void> {
    await tx.execute(sql`
      SELECT
        set_config(
          'statement_timeout',
          ${String(Math.max(1, Math.floor(ms)))},
          TRUE
        )
    `);
  }

  async listContent(tx: Tx, statement: SQL): Promise<ContentRow[]> {
    const { rows } = await tx.execute<ContentRow>(statement);
    return rows;
  }

  async listMetadata(tx: Tx, statement: SQL): Promise<MetadataRow[]> {
    const { rows } = await tx.execute<MetadataRow>(statement);
    return rows;
  }

  async listOnDemand(tx: Tx, statement: SQL): Promise<OnDemandRow[]> {
    const { rows } = await tx.execute<OnDemandRow>(statement);
    return rows;
  }

  async rankChunks(tx: Tx, statement: SQL): Promise<RankedChunkRow[]> {
    const { rows } = await tx.execute<RankedChunkRow>(statement);
    return rows;
  }
}
