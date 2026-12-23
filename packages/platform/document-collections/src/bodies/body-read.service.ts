import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import { readTexts } from '@offscreen/text-versioning/store';
import type { Tx } from '@offscreen/db';
import type { BodyRepository } from './body.repository.js';

/**
 * The text of each body (a stored text of the collection), by stored-text id. A derived search
 * text is used only for a live body it hashes to; every other body is read through the store.
 * A body the store reports erased, missing or corrupt is an integrity failure that returns no
 * text (DC-76): `CorruptContentError`.
 */
export class BodyReadService {
  constructor(private readonly bodies: Pick<BodyRepository, 'findIndexed'>) {}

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
    for (const read of await readTexts(tx, collectionId, misses)) {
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

  private async readIndexed(
    tx: Tx,
    collectionId: string,
    wanted: readonly string[],
  ): Promise<Map<string, string>> {
    const rows = await this.bodies.findIndexed(tx, collectionId, wanted);
    return new Map(
      rows
        .filter((row) => digestOf(row.text) === row.digest)
        .map((row) => [row.text_id, row.text]),
    );
  }
}
