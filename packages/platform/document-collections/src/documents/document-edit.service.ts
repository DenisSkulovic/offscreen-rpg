import type { Db } from '@offscreen/db';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import type { Actor } from '../operations/operation.types.js';
import { prepareBatch } from './batch.rules.js';
import { editDocumentSchema } from './changes.schema.js';
import type { EditResult } from './edit.types.js';
import type { EditionCommitService } from './edition-commit.service.js';

/** A member's edits of an ordinary collection, each in its own transaction. */
export class DocumentEditService {
  constructor(
    private readonly db: Db,
    private readonly editions: Pick<EditionCommitService, 'commit'>,
  ) {}

  /** Applies a typed batch as one edition. `input` is the BatchInput shape. */
  async applyBatch(actor: Actor, input: unknown): Promise<EditResult> {
    // Validate and hash outside any transaction.
    const prepared = prepareBatch(input);
    if (prepared.kind === 'invalid-input') {
      return prepared;
    }
    const { batch } = prepared;
    const digest = canonicalDigest('edit-batch', actor, batch.digestInput);
    return this.db.transaction((tx) =>
      this.editions.commit(tx, actor, { batch, digest }),
    );
  }

  /** Replaces one document's body, conflicting only on that document's version. */
  async editDocument(actor: Actor, input: unknown): Promise<EditResult> {
    const parsed = editDocumentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        kind: 'invalid-input',
        issues: parsed.error.issues.map(
          (i) => `${i.path.join('.')}: ${i.message}`,
        ),
      };
    }
    const { collectionId, operationId, documentId, expectedVersionId, body } =
      parsed.data;
    return this.applyBatch(actor, {
      collectionId,
      operationId,
      changes: [{ kind: 'update', documentId, expectedVersionId, body }],
    });
  }
}
