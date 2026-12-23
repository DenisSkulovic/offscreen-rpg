import type { Tx } from '@offscreen/db';
import type { EditionDocumentRepository } from './edition-document.repository.js';
import type { EditionRef } from './edition.types.js';

/** At most this many versions per metadata lookup (the overlay mask bound). */
const MAX_METADATA_VERSIONS = 5000;

/** A document and the exact version of it the caller recorded. */
export interface VersionOfDocument {
  readonly documentId: string;
  readonly versionId: string;
}

/** The metadata of one exact document version. */
export interface PinnedMetadata {
  readonly versionId: string;
  readonly title: string;
  readonly labels: string[];
}

const pairKey = (pair: VersionOfDocument) =>
  `${pair.documentId}/${pair.versionId}`;

/** Confirms exact (document, version) pairs a caller recorded, with their metadata. */
export class VersionMetadataService {
  constructor(
    private readonly documents: Pick<EditionDocumentRepository, 'listMetadata'>,
  ) {}

  /**
   * Title and labels of each given document version that is live at `ref`, keyed by document
   * id and carrying the version id it resolved, so a caller confirms the exact pair it asked
   * for. A pair whose version is missing, belongs to another document or is not live at that
   * exact edition of that collection is absent: the caller decides what an absent pair means.
   * Nothing outside `ref` is read. Runs in the caller's transaction, which has authorized it.
   */
  async readVersionMetadata(
    tx: Tx,
    ref: EditionRef,
    pairs: readonly VersionOfDocument[],
  ): Promise<Map<string, PinnedMetadata>> {
    if (pairs.length > MAX_METADATA_VERSIONS) {
      throw new RangeError(
        `readVersionMetadata: more than ${String(MAX_METADATA_VERSIONS)} versions`,
      );
    }
    if (pairs.length === 0) {
      return new Map();
    }
    const wanted = new Set(pairs.map(pairKey));
    const rows = await this.documents.listMetadata(tx, ref, [
      ...new Set(pairs.map((pair) => pair.versionId)),
    ]);
    return new Map(
      rows
        .filter((row) => wanted.has(pairKey(row)))
        .map((row) => [
          row.documentId,
          { versionId: row.versionId, title: row.title, labels: row.labels },
        ]),
    );
  }
}
