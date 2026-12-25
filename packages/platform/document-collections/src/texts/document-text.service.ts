import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { Tx } from '@offscreen/db';
import { NOT_AVAILABLE } from '../operations/operation.types.js';
import type { DocumentVersionRepository } from '../versions/document-version.repository.js';
import type {
  DocumentRead,
  DocumentSelection,
  EditionRef,
} from '../versions/edition.types.js';
import { chunkBounds, chunkTexts } from './body.rules.js';
import type { PlannedBody } from './body.rules.js';
import { sliceUtf16 } from './range.rules.js';
import type { SearchTextRepository } from './search-text.repository.js';

/** Chunk rows are written in bounded statements so each stays inside the statement timeout. */
const CHUNK_INSERT_BATCH = 128;

/**
 * The texts of documents: read back verified, stored, and kept as derived search text.
 * A row of `collection_search_text` exists for a body (stored-text
 * id) while an open version has it or a version with it covers an `eager` indexed edition; its
 * chunk rows are removed with it by CASCADE. Writers hold the collection root FOR UPDATE.
 */
export class DocumentTextService {
  constructor(
    private readonly searchTexts: Pick<
      SearchTextRepository,
      | 'listIndexed'
      | 'listPresentIds'
      | 'insertText'
      | 'insertChunks'
      | 'deleteUnheld'
    >,
    private readonly versions: Pick<DocumentVersionRepository, 'findLive'>,
    private readonly store: Pick<
      TextStoreService,
      'findLiveTextsByDigest' | 'prepareText' | 'putTexts' | 'readTexts'
    >,
  ) {}

  /**
   * The text of each body (a stored text of the collection), by stored-text id. A derived search
   * text is used only for a live body it hashes to; every other body is read through the store.
   * A body the store reports erased, missing or corrupt is an integrity failure that returns no
   * text (DC-76): `CorruptContentError`.
   */
  async readBodies(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<Map<string, string>> {
    const wanted = [...new Set(textIds)];
    if (wanted.length === 0) {
      return new Map();
    }
    const texts = await this.readIndexed(tx, collectionId, wanted);
    const misses = wanted.filter((id) => !texts.has(id));
    for (const read of await this.store.readTexts(tx, collectionId, misses)) {
      if (read.state !== 'present' || read.text === undefined) {
        throw new CorruptContentError(`body is ${read.state}`);
      }
      texts.set(read.id, read.text);
    }
    return texts;
  }

  /** One body; its absence is a failure, never an empty text. */
  async readBody(
    tx: Tx,
    collectionId: string,
    textId: string,
  ): Promise<string> {
    const text = (await this.readBodies(tx, collectionId, [textId])).get(
      textId,
    );
    if (text === undefined) {
      throw new Error('document text is missing');
    }
    return text;
  }

  /** Reads one live document with its verified body, for every form of admission. */
  async readLive(
    tx: Tx,
    ref: EditionRef,
    { documentId, versionId, range }: DocumentSelection,
  ): Promise<DocumentRead> {
    const row = await this.versions.findLive(tx, ref, documentId, versionId);
    if (row === undefined) {
      return NOT_AVAILABLE;
    }
    const text = await this.readBody(tx, ref.collectionId, row.textId);
    const slice =
      range === undefined
        ? ({ kind: 'ok', text } as const)
        : sliceUtf16(text, range.start, range.end);
    if (slice.kind === 'invalid_range') {
      return slice;
    }
    const { textId: _, ...summary } = row;
    return {
      kind: 'ok',
      ...summary,
      text: slice.text,
      utf16Length: text.length,
    };
  }

  /**
   * Stores each distinct new body as a text of the collection, reusing an identical live one,
   * and returns the stored-text id of every body by digest. The root lock is held. A body edited
   * from another is stored as a delta against it when the store's chain policy allows.
   */
  async storeBodies(
    tx: Tx,
    collectionId: string,
    planned: readonly PlannedBody[],
  ): Promise<Map<string, string>> {
    const distinct = [
      ...new Map(planned.map((b) => [b.body.sha256, b])).values(),
    ];
    const ids = await this.store.findLiveTextsByDigest(
      tx,
      collectionId,
      distinct.map(({ body }) => body.sha256),
    );
    const fresh = distinct.filter(({ body }) => !ids.has(body.sha256));
    const stored = await this.insertFresh(tx, collectionId, fresh);
    fresh.forEach(({ body }, index) => {
      const id = stored[index];
      if (id === undefined) {
        throw new Error('The store returned no id for a new body');
      }
      ids.set(body.sha256, id);
    });
    return ids;
  }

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
    const present = await this.searchTexts.listPresentIds(
      tx,
      collectionId,
      ids,
    );
    const missing = ids.filter((id) => !present.has(id)).sort();
    if (missing.length === 0) {
      return;
    }
    const unread = missing.filter((id) => texts.get(id) === undefined);
    const read = await this.readBodies(tx, collectionId, unread);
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
    await this.searchTexts.deleteUnheld(tx, collectionId, textIds);
  }

  private async readIndexed(
    tx: Tx,
    collectionId: string,
    wanted: readonly string[],
  ): Promise<Map<string, string>> {
    const rows = await this.searchTexts.listIndexed(tx, collectionId, wanted);
    return new Map(
      rows
        .filter((row) => calculateDigest(row.text) === row.digest)
        .map((row) => [row.text_id, row.text]),
    );
  }

  private async insertFresh(
    tx: Tx,
    collectionId: string,
    fresh: readonly PlannedBody[],
  ) {
    const baseTexts = await this.readBodies(
      tx,
      collectionId,
      fresh.flatMap(({ baseTextId }) =>
        baseTextId === undefined ? [] : [baseTextId],
      ),
    );
    const prepared = await Promise.all(
      fresh.map(({ body, baseTextId }) => {
        const baseText =
          baseTextId === undefined ? undefined : baseTexts.get(baseTextId);
        return this.store.prepareText(
          body.text,
          baseTextId === undefined || baseText === undefined
            ? undefined
            : { id: baseTextId, text: baseText },
        );
      }),
    );
    const put = await this.store.putTexts(tx, collectionId, prepared);
    if (put.erased) {
      throw new Error('Collection content is erased');
    }
    return put.ids;
  }

  private async insertIndexed(
    tx: Tx,
    collectionId: string,
    textId: string,
    text: string,
  ): Promise<void> {
    await this.searchTexts.insertText(tx, collectionId, textId, text);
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
      await this.searchTexts.insertChunks(tx, collectionId, textId, batch);
    }
  }
}
