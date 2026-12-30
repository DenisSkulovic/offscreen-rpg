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
  assignAliases,
  splitReferences,
  type AdmittedSource,
  type RequestedReference,
  type ResolvedReference,
} from './reference.rules.js';

type SourceAdoption = Pick<
  DocumentCollectionServices['adoption'],
  'adoptCurrentEdition' | 'requireAdoptableEdition'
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

/** The references a story asks for; it takes in each new one as its adopter. */
export interface StoryReferences {
  readonly storyId: string;
  readonly references: readonly RequestedReference[];
}

/** Turns a chosen profile and chosen references into the exact versions a revision pins. */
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
    const references = await this.adoptCreationReferences(tx, actor, choices);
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

  /**
   * Unchanged references (same collection and edition as `carried`) keep their edition and
   * alias with no source recheck. New or changed ones are admitted with the adoption service
   * under source-root locks taken in sorted collection-id order, with the story as their
   * adopter. Returns the request position
   * of the first source that is not adoptable instead of references.
   */
  async resolveReferences(
    tx: Tx,
    actor: Actor,
    { storyId, references: requested }: StoryReferences,
    carried: ReadonlyMap<string, { edition: number; alias: string }>,
  ): Promise<ResolvedReference[] | { readonly unavailableAt: number }> {
    const { kept, fresh } = splitReferences(requested, carried);
    const admitted = await this.admitSources(tx, actor, storyId, fresh);
    if ('unavailable' in admitted) {
      return { unavailableAt: requested.indexOf(admitted.unavailable) };
    }
    return assignAliases(requested, kept, admitted);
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

  private async adoptCreationReferences(
    tx: Tx,
    actor: Actor,
    { storyId, references }: CreationChoices,
  ): Promise<ResolvedReference[]> {
    const resolved = await this.resolveReferences(
      tx,
      actor,
      {
        storyId,
        references: references.map((collectionId) => ({
          collectionId,
          edition: 'current',
        })),
      },
      new Map(),
    );
    if ('unavailableAt' in resolved) {
      throw new StoryCreationRefused({
        kind: 'not-available',
        subject: { kind: 'reference', position: resolved.unavailableAt },
      });
    }
    return resolved;
  }

  /** Admits each reference in the given (sorted) order, or names the first one not adoptable. */
  private async admitSources(
    tx: Tx,
    actor: Actor,
    storyId: string,
    fresh: readonly RequestedReference[],
  ): Promise<
    Map<string, AdmittedSource> | { readonly unavailable: RequestedReference }
  > {
    const admitted = new Map<string, AdmittedSource>();
    for (const ref of fresh) {
      const adoption = await this.adopt(tx, actor, storyId, ref);
      if (adoption.kind !== 'ok') {
        return { unavailable: ref };
      }
      admitted.set(ref.collectionId, {
        edition: adoption.pin.edition,
        title: adoption.title,
      });
    }
    return admitted;
  }

  private adopt(
    tx: Tx,
    actor: Actor,
    storyId: string,
    { collectionId, edition }: RequestedReference,
  ) {
    return edition === 'current'
      ? this.sources.adoptCurrentEdition(tx, actor, storyId, collectionId)
      : this.sources.requireAdoptableEdition(tx, actor, storyId, {
          collectionId,
          edition,
        });
  }
}
