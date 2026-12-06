import { randomUUID } from 'node:crypto';
import {
  createManagedCollection,
  type Actor,
  type Db,
  type Tx,
} from '@offscreen/document-collections';
import { requireSelectableProfileInTransaction } from '@offscreen/storyteller';
import { resolveReferences } from '../configuration/references.js';
import { writeConfiguration } from '../configuration/write-configuration.js';
import { story, storyMember } from '../db/tables.js';
import {
  deriveManagedCollectionOperationId,
  deriveStoryId,
  requestDigest,
} from './identity.js';
import { lockMember, lockStory } from './locks.js';
import { findReceipt, insertReceipt } from './receipts.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  Rollback,
  type CreateStoryResult,
} from './results.js';
import { actorSchema, createStorySchema, issuesOf } from './schemas.js';

/**
 * Atomic Story creation. One transaction:
 *   1. receipt lookup by (actor, key): the same digest replays the stored result
 *      after a current-membership check and never re-admits sources; a different
 *      digest is `operation-conflict`. Nothing has been written yet, so a
 *      conflict cannot leave a collection behind;
 *   2. the managed collection, under an operation id derived (own label) from
 *      actor and key. Its creation namespace is the unique (creator, operationId)
 *      key: a concurrent identical request blocks on it until the winner commits,
 *      then takes the replay branch (re-reads the winner's receipt);
 *   3. story root, owner member, then profile selection and source admission
 *      (lock order: story, member, profile roots, collection roots), the
 *      configuration revision 1 and the receipt. Any refusal after a write throws
 *      `Rollback`, which discards the collection, story and member rows too.
 */
export async function createStory(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<CreateStoryResult> {
  const trusted = actorSchema.safeParse(actor);
  const parsed = createStorySchema.safeParse(input);
  if (!trusted.success || !parsed.success)
    return {
      kind: 'invalid-input',
      issues: issuesOf((trusted.error ?? parsed.error) as never),
    };
  const { operationId: key, title, profilePin, direction, references } =
    parsed.data;
  const digest = requestDigest('create-story', actor, {
    title,
    profilePin,
    direction,
    references,
  });
  const storyId = deriveStoryId(actor, key);
  const collectionOperationId = deriveManagedCollectionOperationId(actor, key);

  try {
    return await db.transaction(async (tx): Promise<CreateStoryResult> => {
      const replay = await replayCreate(tx, actor, key, digest);
      if (replay) return replay;

      const managed = await createManagedCollection(
        tx,
        { scopeId: `story:${storyId}`, actorId: actor.userId },
        { operationId: collectionOperationId, title },
      );
      if (managed.kind === 'operation-conflict') return OPERATION_CONFLICT;
      if (managed.kind === 'invalid-input')
        throw new Error(`managed collection input refused: ${managed.issues.join('; ')}`);
      if (managed.replayed) {
        // A concurrent identical request committed first; adopt its result.
        const winner = await replayCreate(tx, actor, key, digest);
        if (winner) return winner;
        throw new Error('managed collection exists without a story receipt');
      }

      await tx.insert(story).values({
        id: storyId,
        title,
        lifecycle: 'active',
        managedCollectionId: managed.collectionId,
        currentConfigurationRevision: 1,
      });
      await tx.insert(storyMember).values({
        id: randomUUID(),
        storyId,
        userId: actor.userId,
        canAdmin: true,
        canRead: true,
        canPlay: true,
      });

      const selection = await requireSelectableProfileInTransaction(
        tx,
        actor.userId,
        profilePin,
      );
      if (selection.status === 'copy-first') throw new Rollback(COPY_FIRST);
      if (selection.status === 'not-available')
        throw new Rollback(NOT_AVAILABLE);

      const resolved = await resolveReferences(tx, actor, references, new Map());
      if (resolved === undefined) throw new Rollback(NOT_AVAILABLE);

      await writeConfiguration(tx, {
        storyId,
        revision: 1,
        profileId: selection.pin.profileId,
        profileRevisionId: selection.pin.revisionId,
        direction,
        references: resolved,
      });
      if (!(await insertReceipt(tx, actor, key, 'create-story', digest, storyId, 1)))
        throw new Rollback(OPERATION_CONFLICT);
      return { kind: 'created', storyId, configurationRevision: 1, replayed: false };
    });
  } catch (error) {
    if (error instanceof Rollback) return error.outcome;
    throw error;
  }
}

async function replayCreate(
  tx: Tx,
  actor: Actor,
  key: string,
  digest: string,
): Promise<CreateStoryResult | undefined> {
  const receipt = await findReceipt(tx, actor, key);
  if (!receipt) return undefined;
  if (receipt.action !== 'create-story' || receipt.digest !== digest)
    return OPERATION_CONFLICT;
  if (receipt.storyId === null || receipt.resultConfigurationRevision === null)
    throw new Error('create-story receipt without a result');
  // Current authority: a removed owner learns nothing. Root, then member row.
  const root = await lockStory(tx, receipt.storyId, 'share');
  const member = root
    ? await lockMember(tx, receipt.storyId, actor.userId, 'share')
    : undefined;
  if (!root || !member) return NOT_AVAILABLE;
  return {
    kind: 'created',
    storyId: receipt.storyId,
    configurationRevision: receipt.resultConfigurationRevision,
    replayed: true,
  };
}
