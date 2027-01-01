import type {
  Actor,
  DocumentCollectionServices,
} from '@offscreen/document-collections';
import type { ProfilePin, ProfilePinService } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import { StoryCreationRefused } from '../story/story.errors.js';
import {
  COPY_FIRST,
  NOT_AVAILABLE,
  PROFILE_NOT_AVAILABLE,
  type CopyFirst,
  type NotAvailable,
} from '../story/story.types.js';
import {
  nameReferences,
  type AdmittedSource,
  type ResolvedReference,
} from './reference.rules.js';

type SourceAdoption = Pick<
  DocumentCollectionServices['adoption'],
  'adoptCurrentEdition'
>;

/**
 * A creation's choices as the caller made them: the profile and the reference collections,
 * which the new story takes in under its own id.
 */
export interface CreationChoices {
  readonly storyId: string;
  readonly profile: 'default' | ProfilePin;
  readonly references: readonly string[];
}

/** Turns a chosen profile and chosen collections into the exact versions a revision pins. */
export class ConfigurationChoiceService {
  constructor(
    private readonly pins: Pick<
      ProfilePinService,
      'findDefault' | 'requireSelectable'
    >,
    private readonly sources: SourceAdoption,
  ) {}

  /**
   * A new story's choices: the profile revision the caller named (or the current default) and
   * each reference at its current edition, both admitted for the actor. Every refusal throws
   * `StoryCreationRefused` so the caller's savepoint rolls back.
   */
  async resolveCreation(
    tx: Tx,
    actor: Actor,
    choices: CreationChoices,
  ): Promise<{ pin: ProfilePin; references: ResolvedReference[] }> {
    const pin = await this.selectCreationProfile(tx, actor, choices.profile);
    const references = await this.adoptReferences(tx, actor, choices);
    return { pin, references };
  }

  /** A save keeps the current pin unless a different one is named. A refusal is returned. */
  async choosePin(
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
    const selection = await this.pins.requireSelectable(
      tx,
      actor.userId,
      named,
    );
    if (selection.status === 'copy-first') {
      return COPY_FIRST;
    }
    return selection.status === 'not-available' ? NOT_AVAILABLE : selection.pin;
  }

  private async selectCreationProfile(
    tx: Tx,
    actor: Actor,
    profile: CreationChoices['profile'],
  ): Promise<ProfilePin> {
    const named = await this.namePin(tx, profile);
    const selection = await this.pins.requireSelectable(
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
    const current = await this.pins.findDefault(tx);
    if (current.status !== 'available') {
      throw new StoryCreationRefused(PROFILE_NOT_AVAILABLE);
    }
    return current.pin;
  }

  /**
   * Each collection at its current edition, with the story as its adopter, under source-root
   * locks taken in sorted collection-id order. The first one not adoptable is named by its
   * position in the request.
   */
  private async adoptReferences(
    tx: Tx,
    actor: Actor,
    { storyId, references }: CreationChoices,
  ): Promise<ResolvedReference[]> {
    const admitted = new Map<string, AdmittedSource>();
    for (const collectionId of [...references].sort()) {
      const adoption = await this.sources.adoptCurrentEdition(
        tx,
        actor,
        storyId,
        collectionId,
      );
      if (adoption.kind !== 'ok') {
        throw new StoryCreationRefused({
          kind: 'not-available',
          subject: {
            kind: 'reference',
            position: references.indexOf(collectionId),
          },
        });
      }
      admitted.set(collectionId, {
        edition: adoption.pin.edition,
        title: adoption.title,
      });
    }
    return nameReferences(references, admitted);
  }
}
