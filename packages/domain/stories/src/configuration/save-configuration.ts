import { and, eq } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { requireSelectableProfileInTransaction } from '@offscreen/storyteller';
import type { Db, Tx } from '@offscreen/db';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';
import { intentDigest, requestIntent } from '../stories/identity.js';
import { lockMember, lockStory } from '../stories/locks.js';
import {
  findReceipt,
  insertReceipt,
  sameIntent,
  type ReceiptIntent,
} from '../stories/receipts.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type NotAvailable,
  type OperationConflict,
  type SaveConfigurationResult,
} from '../stories/results.js';
import {
  actorSchema,
  issuesOf,
  saveConfigurationSchema,
  type SaveConfigurationInput,
} from '../stories/schemas.js';
import {
  storedCreativeSettingsSchema,
  validateSettings,
} from './creative-settings.js';
import { resolveReferences } from './references.js';
import { writeConfiguration } from './write-configuration.js';

/**
 * Saves a configuration in one native transaction (`appendRevision`). A refusal that
 * `appendRevision` decides after it has written is thrown as `SaveRefused` so the whole
 * transaction rolls back, and returned here; every other failure propagates unchanged.
 */
export async function saveConfiguration(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<SaveConfigurationResult> {
  const trusted = actorSchema.safeParse(actor);
  const parsed = saveConfigurationSchema.safeParse(input);
  if (!trusted.success) {
    return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
  }
  if (!parsed.success) {
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  }
  const save = parsed.data;
  const intent = requestIntent('save-configuration', actor, {
    storyId: save.storyId,
    expectedRevision: save.expectedRevision,
    profilePin: save.profilePin ?? null,
    direction: save.direction,
    references: save.references,
    creativeSettings: save.creativeSettings,
  });
  const request = { intent, digest: intentDigest(intent) };

  try {
    return await db.transaction((tx) =>
      appendRevision(tx, actor, save, request),
    );
  } catch (error) {
    if (error instanceof SaveRefused) {
      return error.outcome;
    }
    throw error;
  }
}

/** A refusal decided after the save has written; thrown so its transaction rolls back. */
class SaveRefused extends Error {
  constructor(readonly outcome: NotAvailable | OperationConflict) {
    super(outcome.kind);
    this.name = 'SaveRefused';
  }
}

/**
 * Appends configuration revision N+1 after an exact-revision compare-and-set, in order:
 *   story root FOR NO KEY UPDATE; current authority (member row, `can_admin`); receipt lookup
 *   (an equal intent replays the stored result, a different one conflicts) before the CAS;
 *   CAS on the current revision; the settings against the carried ceiling and locks; profile
 *   selection only when the pin changed; source admission only for new or changed references
 *   (sorted collection-root locks); the revision, the pointer and the receipt.
 * A missing story, a non-member and a non-admin are all `not-available`. Refusals before the
 * first write are returned. Two can come after it and throw `SaveRefused`:
 *   - an unadoptable source, after earlier references were already pinned and indexed;
 *   - a receipt key taken by a concurrent save of the same actor and key on another story,
 *     which does not share this story's root lock (the intents differ, so it conflicts).
 */
async function appendRevision(
  tx: Tx,
  actor: Actor,
  save: SaveConfigurationInput,
  request: ReceiptIntent,
): Promise<SaveConfigurationResult> {
  const {
    storyId,
    expectedRevision,
    key,
    profilePin,
    direction,
    references,
    creativeSettings,
  } = save;
  // Authority: the story root, then the actor's member row.
  const root = await lockStory(tx, storyId, 'no key update');
  if (!root) {
    return NOT_AVAILABLE;
  }
  const member = await lockMember(tx, storyId, actor.userId, 'share');
  if (!member?.canAdmin) {
    return NOT_AVAILABLE;
  }

  // Replay or conflict on the key, before the compare-and-set.
  const receipt = await findReceipt(tx, actor, 'save-configuration', key);
  if (receipt) {
    if (
      !sameIntent(receipt, request) ||
      receipt.storyId !== storyId ||
      receipt.resultConfigurationRevision === null
    ) {
      return OPERATION_CONFLICT;
    }
    return {
      kind: 'saved',
      storyId,
      configurationRevision: receipt.resultConfigurationRevision,
      replayed: true,
    };
  }

  // Compare-and-set, then settings within the ceiling and locks fixed at creation.
  const current = root.currentConfigurationRevision;
  if (current !== expectedRevision) {
    return { kind: 'stale-revision', currentRevision: current };
  }

  const [config] = await tx
    .select({
      profileId: storyConfiguration.profileId,
      profileRevisionId: storyConfiguration.profileRevisionId,
      creativeSettings: storyConfiguration.creativeSettings,
    })
    .from(storyConfiguration)
    .where(
      and(
        eq(storyConfiguration.storyId, storyId),
        eq(storyConfiguration.revision, current),
      ),
    );
  if (!config) {
    throw new Error('story has no current configuration');
  }
  const stored = storedCreativeSettingsSchema.parse(config.creativeSettings);
  const checked = validateSettings(
    creativeSettings,
    stored.inventionCeiling,
    stored.locks,
    stored.invention,
  );
  if (checked.kind !== 'ok') {
    return checked;
  }

  // Profile: keep the current pin unless a different one is named.
  let pin = {
    profileId: config.profileId,
    revisionId: config.profileRevisionId,
  };
  if (
    profilePin !== undefined &&
    (profilePin.profileId !== pin.profileId ||
      profilePin.revisionId !== pin.revisionId)
  ) {
    const selection = await requireSelectableProfileInTransaction(
      tx,
      actor.userId,
      profilePin,
    );
    if (selection.status === 'copy-first') {
      return COPY_FIRST;
    }
    if (selection.status === 'not-available') {
      return NOT_AVAILABLE;
    }
    pin = selection.pin;
  }

  // Sources. Adoption may write, so every refusal from here on throws.
  const resolved = await resolveReferences(
    tx,
    actor,
    references,
    await carriedReferences(tx, storyId, current),
  );
  if ('unavailableAt' in resolved) {
    throw new SaveRefused(NOT_AVAILABLE);
  }

  // Append the revision, advance the pointer and record the receipt.
  const next = current + 1;
  await writeConfiguration(tx, {
    storyId,
    revision: next,
    profileId: pin.profileId,
    profileRevisionId: pin.revisionId,
    direction,
    references: resolved,
    creativeSettings: {
      ...creativeSettings,
      inventionCeiling: stored.inventionCeiling,
      locks: stored.locks,
    },
  });
  await tx
    .update(story)
    .set({ currentConfigurationRevision: next })
    .where(eq(story.id, storyId));
  if (
    !(await insertReceipt(
      tx,
      actor,
      key,
      'save-configuration',
      request,
      storyId,
      next,
    ))
  ) {
    throw new SaveRefused(OPERATION_CONFLICT);
  }
  return {
    kind: 'saved',
    storyId,
    configurationRevision: next,
    replayed: false,
  };
}

async function carriedReferences(
  tx: Tx,
  storyId: string,
  revision: number,
): Promise<Map<string, { edition: number; alias: string }>> {
  const rows = await tx
    .select({
      collectionId: storyConfigurationReference.collectionId,
      edition: storyConfigurationReference.edition,
      alias: storyConfigurationReference.alias,
    })
    .from(storyConfigurationReference)
    .where(
      and(
        eq(storyConfigurationReference.storyId, storyId),
        eq(storyConfigurationReference.configurationRevision, revision),
      ),
    );
  return new Map(
    rows.map((r) => [r.collectionId, { edition: r.edition, alias: r.alias }]),
  );
}
