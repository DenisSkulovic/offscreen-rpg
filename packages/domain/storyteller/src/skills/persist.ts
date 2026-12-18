import { eq, sql, TransactionRollbackError } from 'drizzle-orm';
import type { SkillSource } from '@mastra/core/workspace';
import type { SkillVersionTree } from '@mastra/core/storage';
import type { Db, Tx } from '@offscreen/db';
import { skillVersion } from '../db/tables/index.js';
import { PostgresBlobStore, verifySkillTreeBlobs } from './blob-store.js';
import {
  prepareSkill,
  type PreparedSkill,
  type SkillRefusal,
} from './prepare.js';

/**
 * Whether a prepared skill's tree has the claimed digest and its blobs are
 * exactly the tree's: one entry per distinct referenced hash, none extra, each
 * with matching bytes and length.
 */
async function preparedSkillIntact(skill: PreparedSkill): Promise<boolean> {
  const referenced = new Set(
    Object.values(skill.tree.entries).map((entry) => entry.blobHash),
  );
  const blobs = new Map(skill.blobs.map((blob) => [blob.hash, blob]));
  // The verification finds every referenced hash, so equal sizes mean equal sets.
  return (
    blobs.size === skill.blobs.length &&
    blobs.size === referenced.size &&
    (await verifySkillTreeBlobs(
      { getMany: () => Promise.resolve(blobs) },
      skill.tree,
      skill.digest,
    ))
  );
}

export type PublishResult =
  | { status: 'refused'; code: SkillRefusal; path?: string }
  | {
      status: 'published';
      skillVersionId: string;
      name: string;
      version: number;
      digest: string;
      /** False when the identical version already existed. */
      created: boolean;
    };

/**
 * Publish one skill version: blobs and version in one transaction. The digest
 * is the identity, so republishing identical content returns the existing
 * version. A per-name advisory lock serializes version numbering. A version is
 * recorded only when the prepared tree has its claimed digest and the stored
 * blobs, including any reused from earlier versions, are exactly its bytes;
 * stored blobs are never rewritten.
 */
export async function persistPreparedSkill(
  db: Db,
  skill: PreparedSkill,
): Promise<PublishResult> {
  if (!(await preparedSkillIntact(skill))) {
    return { status: 'refused', code: 'integrity-mismatch' };
  }
  // A refusal after blobs were inserted rolls them back with the transaction.
  const outcome = { refused: false };
  try {
    return await db.transaction(async (tx) => {
      const result = await persistInTransaction(tx, skill);
      if (result.status === 'refused') {
        outcome.refused = true;
        tx.rollback();
      }
      return result;
    });
  } catch (error) {
    if (outcome.refused && error instanceof TransactionRollbackError) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    throw error;
  }
}

async function persistInTransaction(
  tx: Tx,
  skill: PreparedSkill,
): Promise<PublishResult> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${'skill_version:' + skill.name}, 0))`,
  );
  const blobStore = new PostgresBlobStore(tx);
  const [existing] = await tx
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.digest, skill.digest));
  if (!existing) {
    await blobStore.putMany(skill.blobs);
  }
  // Inserting keeps any stored copy of a hash, so the stored bytes are what is checked.
  const tree = (existing?.tree ?? skill.tree) as SkillVersionTree;
  if (!(await verifySkillTreeBlobs(blobStore, tree, skill.digest))) {
    return { status: 'refused', code: 'integrity-mismatch' };
  }
  if (existing) {
    return published(existing, false);
  }
  const [latest] = await tx
    .select({
      version: sql<number>`coalesce(max(${skillVersion.version}), 0)`,
    })
    .from(skillVersion)
    .where(eq(skillVersion.name, skill.name));
  const row = {
    id: crypto.randomUUID(),
    name: skill.name,
    version: (latest?.version ?? 0) + 1,
    digest: skill.digest,
    tree: skill.tree,
  };
  await tx.insert(skillVersion).values(row);
  return published(row, true);
}

const published = (
  row: { id: string; name: string; version: number; digest: string },
  created: boolean,
): PublishResult => ({
  status: 'published',
  skillVersionId: row.id,
  name: row.name,
  version: row.version,
  digest: row.digest,
  created,
});

export async function publishSkill(
  db: Db,
  source: SkillSource,
  path: string,
): Promise<PublishResult> {
  const prepared = await prepareSkill(source, path);
  if (prepared.status === 'refused') {
    return prepared;
  }
  return persistPreparedSkill(db, prepared.skill);
}
