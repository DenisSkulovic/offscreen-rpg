import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ContentRow, MetadataRow, OnDemandRow } from './search.types.js';

export interface RankedChunkRow extends Record<string, unknown> {
  id: string;
  score: string;
  best_chunk: number;
}

/** Executes the search statements of `search-statement.mapper.ts`. */
export class SearchRepository {
  /** Bounds the statements that follow in the transaction. */
  async setStatementTimeout(tx: Tx, ms: number): Promise<void> {
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(ms)))}, true)`,
    );
  }

  async findContent(tx: Tx, statement: SQL): Promise<ContentRow[]> {
    return (await tx.execute<ContentRow>(statement)).rows;
  }

  async findMetadata(tx: Tx, statement: SQL): Promise<MetadataRow[]> {
    return (await tx.execute<MetadataRow>(statement)).rows;
  }

  async findOnDemand(tx: Tx, statement: SQL): Promise<OnDemandRow[]> {
    return (await tx.execute<OnDemandRow>(statement)).rows;
  }

  async rankChunks(tx: Tx, statement: SQL): Promise<RankedChunkRow[]> {
    return (await tx.execute<RankedChunkRow>(statement)).rows;
  }
}
