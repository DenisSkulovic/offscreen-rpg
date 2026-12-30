import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { requestDigest } from '../receipts/identity.rules.js';
import type { RequestReceiptService } from '../receipts/request-receipt.service.js';
import { issuesOf } from '../story/invalid-input.mapper.js';
import {
  actorSchema,
  changeDirectionSchema,
  saveConfigurationSchema,
  type ChangeDirectionInput,
  type SaveConfigurationInput,
} from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import { followingTitle } from '../story/story-title.rules.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type ChangeDirectionResult,
  type CopyFirst,
  type NotAvailable,
  type SaveConfigurationResult,
} from '../story/story.types.js';
import type {
  ConfigurationChoiceService,
  CreationChoices,
} from './configuration-choice.service.js';
import { decodeDirection } from './direction.mapper.js';
import { SaveRefused } from './configuration.errors.js';
import type {
  ConfigurationRepository,
  NewConfiguration,
} from './configuration.repository.js';

/** A new story's first configuration: the actor's choices and the text it begins with. */
export interface FirstConfiguration extends CreationChoices {
  readonly storyId: string;
  readonly direction: string;
  readonly storytellerPrompt: string | null;
}

/** The revision that was appended and is now current. */
interface AppendedRevision {
  readonly kind: 'appended';
  readonly revision: number;
}

/** A story's settings, each change saved as a new immutable revision. */
export class ConfigurationService {
  constructor(
    private readonly receipts: Pick<
      RequestReceiptService,
      'admitSave' | 'record'
    >,
    private readonly choices: Pick<
      ConfigurationChoiceService,
      'resolveCreation' | 'choosePin' | 'resolveReferences'
    >,
    private readonly configurations: Pick<
      ConfigurationRepository,
      'find' | 'findCarriedReferences' | 'listReferences' | 'insert'
    >,
    private readonly stories: Pick<
      StoryRepository,
      'find' | 'setCurrentRevision' | 'setTitle'
    >,
  ) {}

  /**
   * Saves the configuration as the story's next revision, in one native transaction. A refusal
   * decided after the save has written is thrown as `SaveRefused` so the whole transaction
   * rolls back, and returned here; every other failure propagates unchanged.
   */
  async save(
    db: Pick<Db, 'transaction'>,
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
    const digest = requestDigest('save-configuration', actor, {
      storyId: save.storyId,
      expectedRevision: save.expectedRevision,
      profilePin: save.profilePin ?? null,
      direction: save.direction,
      references: save.references,
    });

    try {
      return await db.transaction((tx) =>
        this.saveRevision(tx, actor, save, digest),
      );
    } catch (error) {
      if (error instanceof SaveRefused) {
        return error.outcome;
      }
      throw error;
    }
  }

  /**
   * Another Story Prompt as the story's next revision, inside the caller's transaction, which
   * holds the story's lock. The caller has decided the right to change it.
   */
  async changeDirection(
    tx: Tx,
    input: unknown,
  ): Promise<ChangeDirectionResult> {
    const parsed = changeDirectionSchema.safeParse(input);
    if (!parsed.success) {
      return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
    }
    return await this.replaceDirection(tx, parsed.data);
  }

  /**
   * Revision 1 of a story whose root and owner the caller has written, inside the caller's
   * savepoint: a refused choice throws `StoryCreationRefused`.
   */
  async writeFirst(
    tx: Tx,
    actor: Actor,
    first: FirstConfiguration,
  ): Promise<void> {
    const { pin, references } = await this.choices.resolveCreation(
      tx,
      actor,
      first,
    );
    await this.configurations.insert(tx, {
      storyId: first.storyId,
      revision: 1,
      profileId: pin.profileId,
      profileRevisionId: pin.revisionId,
      direction: first.direction,
      storytellerPrompt: first.storytellerPrompt,
      references,
    });
  }

  /** A text that is current already is answered before the named revision is compared. */
  private async replaceDirection(
    tx: Tx,
    { storyId, expectedRevision, direction }: ChangeDirectionInput,
  ): Promise<ChangeDirectionResult> {
    const story = await this.stories.find(tx, storyId);
    if (!story) {
      throw new Error('story does not exist');
    }
    const current = story.currentConfigurationRevision;
    const previous = await this.findCurrent(tx, storyId, current);
    if (decodeDirection(previous.direction) === direction) {
      return { kind: 'saved', storyId, configurationRevision: current };
    }
    if (current !== expectedRevision) {
      return { kind: 'stale-revision', currentRevision: current };
    }
    const next = await this.appendNext(tx, {
      storyId,
      revision: current + 1,
      profileId: previous.profileId,
      profileRevisionId: previous.profileRevisionId,
      direction,
      storytellerPrompt: previous.storytellerPrompt,
      references: await this.configurations.listReferences(
        tx,
        storyId,
        current,
      ),
    });
    await this.followPrompt(tx, storyId, story.title, [
      decodeDirection(previous.direction),
      direction,
    ]);
    return { kind: 'saved', storyId, configurationRevision: next };
  }

  /** STY-78 */
  private async followPrompt(
    tx: Tx,
    storyId: string,
    title: string,
    [previous, next]: readonly [string, string],
  ): Promise<void> {
    const following = followingTitle(title, previous, next);
    if (following !== title) {
      await this.stories.setTitle(tx, storyId, following);
    }
  }

  private async findCurrent(tx: Tx, storyId: string, revision: number) {
    const row = await this.configurations.find(tx, storyId, revision);
    if (!row) {
      throw new Error('story has no current configuration');
    }
    return row;
  }

  /** The revision, then the pointer to it. */
  private async appendNext(tx: Tx, next: NewConfiguration): Promise<number> {
    await this.configurations.insert(tx, next);
    await this.stories.setCurrentRevision(tx, next.storyId, next.revision);
    return next.revision;
  }

  private async saveRevision(
    tx: Tx,
    actor: Actor,
    save: SaveConfigurationInput,
    digest: string,
  ): Promise<SaveConfigurationResult> {
    const admitted = await this.receipts.admitSave(tx, actor, save, digest);
    if (admitted.kind !== 'admitted') {
      return admitted;
    }
    const appended = await this.appendRevision(
      tx,
      actor,
      save,
      admitted.currentRevision,
    );
    if (appended.kind !== 'appended') {
      return appended;
    }
    await this.recordReceipt(tx, actor, save, {
      digest,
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
   * Profile selection only when the pin changed; source admission only for new or changed
   * references; then the revision and the pointer. Profile refusals are returned, as nothing
   * is written yet. An unadoptable source comes after earlier references were already pinned
   * and indexed, so it throws `SaveRefused`.
   */
  private async appendRevision(
    tx: Tx,
    actor: Actor,
    save: SaveConfigurationInput,
    current: number,
  ): Promise<AppendedRevision | CopyFirst | NotAvailable> {
    const { storyId } = save;
    const previous = await this.findCurrent(tx, storyId, current);
    const pin = await this.choices.choosePin(tx, actor, save.profilePin, {
      profileId: previous.profileId,
      revisionId: previous.profileRevisionId,
    });
    if ('kind' in pin) {
      return pin;
    }

    // Sources. Adoption may write, so every refusal from here on throws.
    const resolved = await this.choices.resolveReferences(
      tx,
      actor,
      { storyId, references: save.references },
      await this.configurations.findCarriedReferences(tx, storyId, current),
    );
    if ('unavailableAt' in resolved) {
      throw new SaveRefused(NOT_AVAILABLE);
    }

    const next = await this.appendNext(tx, {
      storyId,
      revision: current + 1,
      profileId: pin.profileId,
      profileRevisionId: pin.revisionId,
      direction: save.direction,
      // STY-10: the storyteller prompt stays while the profile stays the same, at any revision.
      storytellerPrompt:
        previous.profileId === pin.profileId
          ? previous.storytellerPrompt
          : null,
      references: resolved,
    });
    return { kind: 'appended', revision: next };
  }

  /**
   * A receipt key taken by a concurrent save of the same actor and key on another story,
   * which does not share this story's root lock, conflicts and rolls the save back.
   */
  private async recordReceipt(
    tx: Tx,
    actor: Actor,
    { key, storyId }: SaveConfigurationInput,
    saved: { digest: string; revision: number },
  ): Promise<void> {
    const recorded = await this.receipts.record(tx, actor, {
      key,
      action: 'save-configuration',
      digest: saved.digest,
      storyId,
      configurationRevision: saved.revision,
    });
    if (!recorded) {
      throw new SaveRefused(OPERATION_CONFLICT);
    }
  }
}
