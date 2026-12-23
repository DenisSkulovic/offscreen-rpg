import type { Tx } from '@offscreen/db';
import type { BodyReadService } from '../bodies/body-read.service.js';
import { chunkBounds, chunkTexts } from '../bodies/body.rules.js';
import type { SearchIndexRepository } from './search-index.repository.js';

/** Chunk rows are written in bounded statements so each stays inside the statement timeout. */
const CHUNK_INSERT_BATCH = 128;

/**
 * Derived search text (STOR-INV-1 §7.1 "Search"). A row of `collection_search_text` exists for a
 * body (stored-text id) while an open version has it or a version with it covers an `eager` indexed edition;
 * its chunk rows are removed with it by CASCADE. Callers hold the collection root FOR UPDATE.
 */
export class SearchIndexService {
  constructor(
    private readonly index: SearchIndexRepository,
    private readonly bodies: Pick<BodyReadService, 'readBodies'>,
  ) {}

  /**
   * Indexes each body (stored-text id) that is not indexed yet. A `text` of `undefined` is read
   * from the store (the stored text must already exist).
   */
  async ensureIndexed(
    tx: Tx,
    collectionId: string,
    texts: ReadonlyMap<string, string | undefined>,
  ): Promise<void> {
    if (texts.size === 0) {
      return;
    }
    const ids = [...texts.keys()];
    const present = await this.index.findPresent(tx, collectionId, ids);
    const missing = ids.filter((id) => !present.has(id)).sort();
    if (missing.length === 0) {
      return;
    }
    const unread = missing.filter((id) => texts.get(id) === undefined);
    const read = await this.bodies.readBodies(tx, collectionId, unread);
    for (const id of missing) {
      const text = texts.get(id) ?? read.get(id);
      if (text === undefined) {
        throw new Error('Indexed text is unavailable');
      }
      await this.insertIndexed(tx, collectionId, id, text);
    }
  }

  /**
   * Drops the search text of each body that no open version holds and no version covering an
   * `eager` indexed edition holds. Run after the edition's intervals are closed and opened.
   */
  async pruneIndexed(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<void> {
    if (textIds.length === 0) {
      return;
    }
    await this.index.deleteUnheld(tx, collectionId, textIds);
  }

  private async insertIndexed(
    tx: Tx,
    collectionId: string,
    textId: string,
    text: string,
  ): Promise<void> {
    await this.index.insertText(tx, collectionId, textId, text);
    const bounds = chunkBounds(text);
    const chunks = chunkTexts(text, bounds);
    for (let from = 0; from < bounds.length; from += CHUNK_INSERT_BATCH) {
      const batch = bounds
        .slice(from, from + CHUNK_INSERT_BATCH)
        .map((bound, offset) => ({
          ordinal: from + offset,
          startCp: bound.startCp,
          endCp: bound.endCp,
          text: chunks[from + offset] ?? '',
        }));
      await this.index.insertChunks(tx, collectionId, textId, batch);
    }
  }
}
