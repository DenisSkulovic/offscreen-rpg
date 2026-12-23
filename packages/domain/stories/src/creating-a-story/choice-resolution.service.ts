import type { Actor } from '@offscreen/document-collections';
import type { ProfilePin, ProfilePinServices } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import type { ReferenceResolutionService } from '../configuration/reference-resolution.service.js';
import type { ResolvedReference } from '../configuration/reference.rules.js';
import { StoryCreationRefused } from '../story/story.errors.js';
import {
  COPY_FIRST,
  PROFILE_NOT_AVAILABLE,
  refUnavailable,
} from '../story/story.types.js';

/** A creation's choices as the caller made them: the profile and the reference collections. */
export interface CreationChoices {
  readonly profile: 'default' | ProfilePin;
  readonly references: readonly string[];
}

/**
 * Resolves a creation's choices to their stored results: the profile revision the caller named
 * (or the current default) and each reference at its current edition, both admitted for the
 * actor. Every refusal throws `StoryCreationRefused` so the caller's savepoint rolls back.
 */
export class ChoiceResolutionService {
  constructor(
    private readonly defaultProfile: Pick<
      ProfilePinServices['defaultProfile'],
      'find'
    >,
    private readonly selection: Pick<
      ProfilePinServices['selection'],
      'requireSelectable'
    >,
    private readonly references: Pick<ReferenceResolutionService, 'resolve'>,
  ) {}

  async resolve(
    tx: Tx,
    actor: Actor,
    choices: CreationChoices,
  ): Promise<{ pin: ProfilePin; references: ResolvedReference[] }> {
    const pin = await this.selectProfile(tx, actor, choices.profile);
    const references = await this.adoptReferences(
      tx,
      actor,
      choices.references,
    );
    return { pin, references };
  }

  private async selectProfile(
    tx: Tx,
    actor: Actor,
    profile: CreationChoices['profile'],
  ): Promise<ProfilePin> {
    const named = await this.namePin(tx, profile);
    const selection = await this.selection.requireSelectable(
      tx,
      actor.userId,
      named,
    );
    if (selection.status === 'copy-first') {
      throw new StoryCreationRefused(COPY_FIRST);
    }
    if (selection.status === 'not-available') {
      throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
    }
    return selection.pin;
  }

  /** `default` is the current default profile revision; a named pin is itself. */
  private async namePin(
    tx: Tx,
    profile: CreationChoices['profile'],
  ): Promise<ProfilePin> {
    if (profile !== 'default') {
      return profile;
    }
    const current = await this.defaultProfile.find(tx);
    if (current.status !== 'available') {
      throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
    }
    return current.pin;
  }

  private async adoptReferences(
    tx: Tx,
    actor: Actor,
    collectionIds: readonly string[],
  ): Promise<ResolvedReference[]> {
    const resolved = await this.references.resolve(
      tx,
      actor,
      collectionIds.map((collectionId) => ({
        collectionId,
        edition: 'current',
      })),
      new Map(),
    );
    if ('unavailableAt' in resolved) {
      throw new StoryCreationRefused(refUnavailable(resolved.unavailableAt));
    }
    return resolved;
  }
}
