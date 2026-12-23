import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

export interface ContentRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
  score: string;
  chunk_text: string | null;
  lines_before: string | number | null;
  verified: boolean;
}

export interface MetadataRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
}

export interface OnDemandRow extends MetadataRow {
  text_id: string;
  byte_length: number | string;
}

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
