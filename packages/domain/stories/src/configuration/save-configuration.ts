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
import { findReceipt, insertReceipt, sameIntent } from '../stories/receipts.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type SaveConfigurationResult,
} from '../stories/results.js';
import {
  actorSchema,
  issuesOf,
  saveConfigurationSchema,
} from '../stories/schemas.js';
import {
  storedCreativeSettingsSchema,
  validateSettings,
} from './creative-settings.js';
import { resolveReferences } from './references.js';
import { writeConfiguration } from './write-configuration.js';

/**
 * Appends configuration revision N+1 after an exact-revision CAS. In order:
 *   story root FOR UPDATE; current authority (member row, `can_admin`, re-read
 *   under the lock); receipt lookup (same digest replays the stored result, a
 *   different digest conflicts) before the CAS; CAS on the current revision;
 *   the settings against the current revision's ceiling and locked values (the
 *   ceiling and locks carry forward; origin pins do not);
 *   profile selection only when the pin changed; source admission only for new
 *   or changed references (sorted collection-root locks); writes and receipt.
 * A non-admin, a non-member and a missing story are all `not-available`. Refusals
 * return before any write, so the transaction commits nothing.
 */
export async function saveConfiguration(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<SaveConfigurationResult> {
  const trusted = actorSchema.safeParse(actor);
  const parsed = saveConfigurationSchema.safeParse(input);
  if (!trusted.success || !parsed.success) {
    return {
      kind: 'invalid-input',
      issues: issuesOf((trusted.error ?? parsed.error) as never),
    };
  }
  const {
    storyId,
    expectedRevision,
    key,
    profilePin,
    direction,
    references,
    creativeSettings,
  } = parsed.data;
  const intent = requestIntent('save-configuration', actor, {
    storyId,
    expectedRevision,
    profilePin: profilePin ?? null,
    direction,
    references,
    creativeSettings,
  });
  const request = { intent, digest: intentDigest(intent) };

  return db.transaction(async (tx): Promise<SaveConfigurationResult> => {
    const root = await lockStory(tx, storyId, 'no key update');
    if (!root) {
      return NOT_AVAILABLE;
    }
    const member = await lockMember(tx, storyId, actor.userId, 'share');
    if (!member || !member.canAdmin) {
      return NOT_AVAILABLE;
    }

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

    const resolved = await resolveReferences(
      tx,
      actor,
      references,
      await carriedReferences(tx, storyId, current),
    );
    if (resolved === undefined) {
      return NOT_AVAILABLE;
    }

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
    )
    // The story-root lock makes a racing receipt impossible; roll back if it happens.
    {
      throw new Error('save-configuration receipt lost its key');
    }
    return {
      kind: 'saved',
      storyId,
      configurationRevision: next,
      replayed: false,
    };
  });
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
