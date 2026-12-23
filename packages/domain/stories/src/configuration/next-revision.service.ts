import type { Actor } from '@offscreen/document-collections';
import type { ProfilePin, ProfilePinServices } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import type { SaveConfigurationInput } from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  type CopyFirst,
  type NotAvailable,
} from '../story/story.types.js';
import type { ConfigurationRepository } from './configuration.repository.js';
import type { ReferenceResolutionService } from './reference-resolution.service.js';
import { SaveRefused } from './save-configuration.errors.js';

/** The revision that was appended and is now current. */
export interface AppendedRevision {
  readonly kind: 'appended';
  readonly revision: number;
}

/** Appends configuration revision N+1 to a story the caller has admitted the save on. */
export class NextRevisionService {
  constructor(
    private readonly configurations: Pick<
      ConfigurationRepository,
      'findProfile' | 'findCarriedReferences' | 'insert'
    >,
    private readonly selection: Pick<
      ProfilePinServices['selection'],
      'requireSelectable'
    >,
    private readonly references: Pick<ReferenceResolutionService, 'resolve'>,
    private readonly stories: Pick<StoryRepository, 'setConfigurationRevision'>,
  ) {}

  /**
   * Profile selection only when the pin changed; source admission only for new or changed
   * references; then the revision and the pointer. Profile refusals are returned, as nothing
   * is written yet. An unadoptable source comes after earlier references were already pinned
   * and indexed, so it throws `SaveRefused`.
   */
  async append(
    tx: Tx,
    actor: Actor,
    save: SaveConfigurationInput,
    current: number,
  ): Promise<AppendedRevision | CopyFirst | NotAvailable> {
    const { storyId } = save;
    const previous = await this.configurations.findProfile(
      tx,
      storyId,
      current,
    );
    if (!previous) {
      throw new Error('story has no current configuration');
    }
    const pin = await this.choosePin(tx, actor, save.profilePin, {
      profileId: previous.profileId,
      revisionId: previous.profileRevisionId,
    });
    if ('kind' in pin) {
      return pin;
    }

    // Sources. Adoption may write, so every refusal from here on throws.
    const resolved = await this.references.resolve(
      tx,
      actor,
      save.references,
      await this.configurations.findCarriedReferences(tx, storyId, current),
    );
    if ('unavailableAt' in resolved) {
      throw new SaveRefused(NOT_AVAILABLE);
    }

    const next = current + 1;
    await this.configurations.insert(tx, {
      storyId,
      revision: next,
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
    await this.stories.setConfigurationRevision(tx, storyId, next);
    return { kind: 'appended', revision: next };
  }

  /** Keeps the current pin unless a different one is named. */
  private async choosePin(
    tx: Tx,
    actor: Actor,
    named: ProfilePin | undefined,
    current: ProfilePin,
  ): Promise<ProfilePin | CopyFirst | NotAvailable> {
    if (
      named === undefined ||
      (named.profileId === current.profileId &&
        named.revisionId === current.revisionId)
    ) {
      return current;
    }
    const selection = await this.selection.requireSelectable(
      tx,
      actor.userId,
      named,
    );
    if (selection.status === 'copy-first') {
      return COPY_FIRST;
    }
    return selection.status === 'not-available' ? NOT_AVAILABLE : selection.pin;
  }
}
