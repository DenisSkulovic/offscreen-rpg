import { storedText } from '@offscreen/text-versioning/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionDocumentVersion } from '../db/tables.js';
import type { NewVersion, OpenVersion } from './edit.types.js';

const versionColumns = {
  documentId: collectionDocumentVersion.documentId,
  path: collectionDocumentVersion.path,
  title: collectionDocumentVersion.title,
  mediaType: collectionDocumentVersion.mediaType,
  labels: collectionDocumentVersion.labels,
  bodyTextId: collectionDocumentVersion.bodyTextId,
  bodyDigest: storedText.digest,
};

/** The join of a version to its body, a stored text of the version's own collection. */
const versionBody = and(
  eq(storedText.scopeId, collectionDocumentVersion.collectionId),
  eq(storedText.id, collectionDocumentVersion.bodyTextId),
);

/** The versions an edit is planned against. */
export class VersionStateRepository {
  async listOpen(tx: Tx, collectionId: string): Promise<OpenVersion[]> {
    return tx
      .select({
        ...versionColumns,
        versionId: collectionDocumentVersion.versionId,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, versionBody)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          isNull(collectionDocumentVersion.toEdition),
        ),
      );
  }

  /** The explicit version, or the last retained one, of a currently removed document. */
  async findRetained(
    tx: Tx,
    collectionId: string,
    documentId: string,
    versionId: string | undefined,
  ): Promise<NewVersion | undefined> {
    const [row] = await tx
      .select(versionColumns)
      .from(collectionDocumentVersion)
      .innerJoin(storedText, versionBody)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          eq(collectionDocumentVersion.documentId, documentId),
          versionId === undefined
            ? undefined
            : eq(collectionDocumentVersion.versionId, versionId),
        ),
      )
      .orderBy(sql`${collectionDocumentVersion.fromEdition} desc`)
      .limit(1);
    return row;
  }
}
