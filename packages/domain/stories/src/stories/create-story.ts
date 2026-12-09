import { randomUUID } from 'node:crypto';
import {
  createManagedCollection,
  type Actor,
} from '@offscreen/document-collections';
import { requireSelectableProfileInTransaction } from '@offscreen/storyteller';
import type { Db, Tx } from '@offscreen/db';
import {
  validateSettings,
  type CreativeSettingsInput,
  type StoredCreativeSettings,
} from '../configuration/creative-settings.js';
import { resolveReferences } from '../configuration/references.js';
import { writeConfiguration } from '../configuration/write-configuration.js';
import { story, storyMember } from '../db/tables.js';
import {
  deriveManagedCollectionOperationId,
  deriveStoryId,
  intentDigest,
  requestIntent,
} from './identity.js';
import { lockMember, lockStory } from './locks.js';
import {
  findReceipt,
  insertReceipt,
  sameIntent,
  type ReceiptIntent,
} from './receipts.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  StoryCreationRefused,
  type CreateStoryResult,
  type InvalidSettings,
} from './results.js';
import {
  actorSchema,
  createStorySchema,
  creationOriginSchema,
  issuesOf,
  type CreationOrigin,
} from './schemas.js';

/**
 * Atomic Story creation as a thin wrapper: one transaction around
 * `createStoryInTransaction`, with the thrown `StoryCreationRefused` returned as a value.
 */
export async function createStory(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<CreateStoryResult> {
  try {
    return await db.transaction((tx) =>
      createStoryInTransaction(tx, actor, input),
    );
  } catch (error) {
    if (error instanceof StoryCreationRefused) {
      return error.outcome;
    }
    throw error;
  }
}

/**
 * The settings revision 1 stores. A prepared release fixes the ceiling and the locks (compared
 * with its own recommended values); otherwise the client states the ceiling and nothing is locked.
 */
function initialSettings(
  given: CreativeSettingsInput,
  origin: CreationOrigin | undefined,
): { kind: 'ok'; settings: StoredCreativeSettings } | InvalidSettings {
  const prepared = origin?.kind === 'prepared' ? origin : undefined;
  const { inventionCeiling: stated, ...settings } = given;
  if (prepared && stated) {
    return {
      kind: 'invalid-settings',
      issues: [{ code: 'ceiling-not-allowed' }],
    };
  }
  const ceiling = prepared ? prepared.inventionCeiling : stated;
  if (!ceiling) {
    return {
      kind: 'invalid-settings',
      issues: [{ code: 'ceiling-required' }],
    };
  }
  const locks = prepared?.locks ?? [];
  const checked = validateSettings(
    settings,
    ceiling,
    locks,
    prepared?.releaseInvention,
  );
  if (checked.kind !== 'ok') {
    return checked;
  }
  return {
    kind: 'ok',
    settings: { ...settings, inventionCeiling: ceiling, locks },
  };
}

/**
 * The single implementation of Story creation, composable in a caller-owned
 * transaction. `origin` is trusted server data (an invalid one throws) and part of the
 * intent. Settings are validated from the input and origin alone, before any query. Order:
 *   1. receipt lookup by (actor, action, key): an identical intent replays the stored
 *      result after a current-membership check and never re-admits sources; a different
 *      intent is `operation-conflict`. Nothing is written yet;
 *   2. the managed collection, under an operation id derived (own label) from actor and
 *      key. Its creation namespace is the unique (creator, operationId) key: a concurrent
 *      identical request blocks on it until the winner commits, then replays;
 *   3. story root, owner member, then profile selection and source admission (lock
 *      order: story, member, profile roots, collection roots), configuration revision 1
 *      and the receipt.
 * Contract: RETURNS only outcomes that occur before any provisional write (invalid
 * input, invalid settings, replay, operation-conflict, a removed member's replay) and the
 * success result.
 * Every refusal after a provisional write THROWS `StoryCreationRefused` out of a savepoint that
 * covers steps 2-3, so a caller-owned transaction can never commit a partial collection,
 * story, member, configuration or receipt, even if the caller catches the error.
 */
export async function createStoryInTransaction(
  tx: Tx,
  actor: Actor,
  input: unknown,
  origin?: CreationOrigin,
): Promise<CreateStoryResult> {
  const source =
    origin === undefined ? undefined : creationOriginSchema.parse(origin);
  const trusted = actorSchema.safeParse(actor);
  const parsed = createStorySchema.safeParse(input);
  if (!trusted.success || !parsed.success) {
    return {
      kind: 'invalid-input',
      issues: issuesOf((trusted.error ?? parsed.error) as never),
    };
  }
  const {
    operationId: key,
    title,
    profilePin,
    direction,
    references,
    creativeSettings,
  } = parsed.data;
  const initial = initialSettings(creativeSettings, source);
  if (initial.kind !== 'ok') {
    return initial;
  }
  const intent = requestIntent('create-story', actor, {
    title,
    profilePin,
    direction,
    references,
    creativeSettings,
    origin: source ?? null,
  });
  const request = { intent, digest: intentDigest(intent) };
  const storyId = deriveStoryId(actor, key);
  const collectionOperationId = deriveManagedCollectionOperationId(actor, key);

  const replay = await replayCreate(tx, actor, key, request);
  if (replay) {
    return replay;
  }

  // A native savepoint: a refusal after a provisional write rolls back to it, so even a
  // caller that catches the thrown error cannot commit a partial Story.
  return tx.transaction(async (sp): Promise<CreateStoryResult> => {
    const managed = await createManagedCollection(
      sp,
      { scopeId: `story:${storyId}`, actorId: actor.userId },
      { operationId: collectionOperationId, title },
    );
    // Both outcomes below precede this function's first write.
    if (managed.kind === 'operation-conflict') {
      return OPERATION_CONFLICT;
    }
    if (managed.kind === 'invalid-input') {
      throw new Error(
        `managed collection input refused: ${managed.issues.join('; ')}`,
      );
    }
    if (managed.replayed) {
      // A concurrent identical request committed first; adopt its result.
      const winner = await replayCreate(sp, actor, key, request);
      if (winner) {
        return winner;
      }
      throw new Error('managed collection exists without a story receipt');
    }

    await sp.insert(story).values({
      id: storyId,
      title,
      lifecycle: 'active',
      managedCollectionId: managed.collectionId,
      currentConfigurationRevision: 1,
    });
    await sp.insert(storyMember).values({
      id: randomUUID(),
      storyId,
      userId: actor.userId,
      canAdmin: true,
      canRead: true,
      canPlay: true,
    });

    const selection = await requireSelectableProfileInTransaction(
      sp,
      actor.userId,
      profilePin,
    );
    if (selection.status === 'copy-first') {
      throw new StoryCreationRefused(COPY_FIRST);
    }
    if (selection.status === 'not-available') {
      throw new StoryCreationRefused(NOT_AVAILABLE);
    }

    const resolved = await resolveReferences(sp, actor, references, new Map());
    if (resolved === undefined) {
      throw new StoryCreationRefused(NOT_AVAILABLE);
    }

    await writeConfiguration(sp, {
      storyId,
      revision: 1,
      profileId: selection.pin.profileId,
      profileRevisionId: selection.pin.revisionId,
      direction,
      references: resolved,
      creativeSettings: initial.settings,
      origin: source,
    });
    if (
      !(await insertReceipt(
        sp,
        actor,
        key,
        'create-story',
        request,
        storyId,
        1,
      ))
    ) {
      throw new StoryCreationRefused(OPERATION_CONFLICT);
    }
    return {
      kind: 'created',
      storyId,
      configurationRevision: 1,
      replayed: false,
    };
  });
}

async function replayCreate(
  tx: Tx,
  actor: Actor,
  key: string,
  request: ReceiptIntent,
): Promise<CreateStoryResult | undefined> {
  const receipt = await findReceipt(tx, actor, 'create-story', key);
  if (!receipt) {
    return undefined;
  }
  if (
    receipt.storyId === null ||
    receipt.resultConfigurationRevision === null
  ) {
    throw new Error('create-story receipt without a result');
  }
  // Current authority first: a removed owner learns nothing (not even a conflict). Root, then member row.
  const root = await lockStory(tx, receipt.storyId, 'share');
  const member = root
    ? await lockMember(tx, receipt.storyId, actor.userId, 'share')
    : undefined;
  if (!root || !member) {
    return NOT_AVAILABLE;
  }
  if (!sameIntent(receipt, request)) {
    return OPERATION_CONFLICT;
  }
  return {
    kind: 'created',
    storyId: receipt.storyId,
    configurationRevision: receipt.resultConfigurationRevision,
    replayed: true,
  };
}
