import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import {
  intentDigest,
  requestIntent,
  type ReceiptIntent,
} from '../receipts/identity.rules.js';
import type { ReceiptRepository } from '../receipts/receipt.repository.js';
import { issuesOf } from '../story/invalid-input.mapper.js';
import {
  actorSchema,
  saveConfigurationSchema,
  type SaveConfigurationInput,
} from '../story/operation.schema.js';
import {
  OPERATION_CONFLICT,
  type SaveConfigurationResult,
} from '../story/story.types.js';
import type { NextRevisionService } from './next-revision.service.js';
import type { SaveAdmissionService } from './save-admission.service.js';
import { SaveRefused } from './save-configuration.errors.js';

/** Saves a configuration as the story's next revision, in one native transaction. */
export class SaveConfigurationService {
  constructor(
    private readonly db: Db,
    private readonly admission: Pick<SaveAdmissionService, 'admit'>,
    private readonly revisions: Pick<NextRevisionService, 'append'>,
    private readonly receipts: Pick<ReceiptRepository, 'insert'>,
  ) {}

  /**
   * A refusal decided after the save has written is thrown as `SaveRefused` so the whole
   * transaction rolls back, and returned here; every other failure propagates unchanged.
   */
  async save(actor: Actor, input: unknown): Promise<SaveConfigurationResult> {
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
    });
    const request = { intent, digest: intentDigest(intent) };

    try {
      return await this.db.transaction((tx) =>
        this.appendRevision(tx, actor, save, request),
      );
    } catch (error) {
      if (error instanceof SaveRefused) {
        return error.outcome;
      }
      throw error;
    }
  }

  private async appendRevision(
    tx: Tx,
    actor: Actor,
    save: SaveConfigurationInput,
    request: ReceiptIntent,
  ): Promise<SaveConfigurationResult> {
    const admitted = await this.admission.admit(tx, actor, save, request);
    if (admitted.kind !== 'admitted') {
      return admitted;
    }
    const appended = await this.revisions.append(
      tx,
      actor,
      save,
      admitted.currentRevision,
    );
    if (appended.kind !== 'appended') {
      return appended;
    }
    await this.recordReceipt(tx, actor, save, {
      request,
      revision: appended.revision,
    });
    return {
      kind: 'saved',
      storyId: save.storyId,
      configurationRevision: appended.revision,
      replayed: false,
    };
  }

  /**
   * A receipt key taken by a concurrent save of the same actor and key on another story,
   * which does not share this story's root lock, conflicts and rolls the save back.
   */
  private async recordReceipt(
    tx: Tx,
    actor: Actor,
    { key, storyId }: SaveConfigurationInput,
    saved: { request: ReceiptIntent; revision: number },
  ): Promise<void> {
    const recorded = await this.receipts.insert(tx, actor, {
      key,
      action: 'save-configuration',
      request: saved.request,
      storyId,
      configurationRevision: saved.revision,
    });
    if (!recorded) {
      throw new SaveRefused(OPERATION_CONFLICT);
    }
  }
}
