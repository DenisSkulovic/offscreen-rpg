import { CorruptContentError } from '@offscreen/text-versioning';
import type { Tx } from '@offscreen/db';
import type { EditionRef } from '../editions/edition.types.js';
import { localizeLine } from './query.rules.js';
import {
  buildContentStatement,
  buildMetadataStatement,
} from './search-statement.mapper.js';
import type { SearchRepository } from './search.repository.js';
import type { SearchPlan } from './search-plan.rules.js';
import type { FoundHits } from './search.types.js';

/** Search answered by one statement: ranked content of an indexed edition, or metadata. */
export class IndexedSearchService {
  constructor(
    private readonly search: Pick<
      SearchRepository,
      'findContent' | 'findMetadata'
    >,
  ) {}

  async findContent(
    tx: Tx,
    scope: EditionRef,
    query: string,
    { masked, after, limit }: SearchPlan,
  ): Promise<FoundHits> {
    const rows = await this.search.findContent(
      tx,
      buildContentStatement(scope, query, {
        masked,
        after,
        fetch: limit + 1,
      }),
    );
    if (rows.some((row) => !row.verified)) {
      throw new CorruptContentError('search text does not match its body');
    }
    return {
      items: rows.map((row) => ({
        documentId: row.document_id,
        versionId: row.version_id,
        path: row.path,
        line: localizeLine(
          query,
          row.chunk_text,
          Number(row.lines_before ?? 0),
        ),
        score: Number(row.score),
      })),
      keys: rows.map((row) => ({
        score: row.score,
        path: row.path,
        documentId: row.document_id,
      })),
      incomplete: false,
    };
  }

  async findMetadata(
    tx: Tx,
    scope: EditionRef,
    query: string,
    { masked, after, limit }: SearchPlan,
  ): Promise<FoundHits> {
    const rows = await this.search.findMetadata(
      tx,
      buildMetadataStatement(scope, query, {
        masked,
        after,
        fetch: limit + 1,
      }),
    );
    return {
      items: rows.map((row) => ({
        documentId: row.document_id,
        versionId: row.version_id,
        path: row.path,
        line: null,
      })),
      keys: rows.map((row) => ({
        path: row.path,
        documentId: row.document_id,
      })),
      incomplete: false,
    };
  }
}
