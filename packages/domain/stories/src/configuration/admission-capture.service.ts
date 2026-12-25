import type { ProfilePinService } from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import type { StoryRepository } from '../story/story.repository.js';
import type { ConfigurationRepository } from './configuration.repository.js';
import { decodeDirection } from './direction.mapper.js';

export interface ConfigurationCapture {
  readonly storyId: string;
  /** The story's Library: its managed collection, which holds its documents. */
  readonly libraryId: string;
  readonly configurationRevision: number;
  readonly direction: string;
  /** The text that writes the story in place of the profile's body, or none (STY-9). */
  readonly storytellerPrompt: string | null;
  readonly profile: {
    readonly profileId: string;
    readonly revisionId: string;
    readonly revision: number;
    /** What writes the story when it has no storyteller prompt of its own. */
    readonly body: string;
    /** Exactly the skill versions of the captured revision, as Storyteller exposes them. */
    readonly skillVersionIds: readonly string[];
  };
  readonly references: readonly {
    readonly collectionId: string;
    readonly edition: number;
    readonly alias: string;
    /** Frozen adoption identity `<collection_id>@<edition>` (R1-9). */
    readonly adoptionId: string;
  }[];
}

/** Captures a story's exact configuration for Play admission. */
export class AdmissionCaptureService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'readRoot'>,
    private readonly configurations: Pick<
      ConfigurationRepository,
      'find' | 'listReferences'
    >,
    private readonly revisions: Pick<ProfilePinService, 'readRevision'>,
  ) {}

  /**
   * Takes no lock of its own: the caller already holds its prefix of the global lock order
   * (story root, member row, ...). Throws on an inconsistent story (a missing row is an
   * integrity failure for a caller that holds the story).
   */
  async readForAdmission(
    tx: Tx,
    storyId: string,
    /** An admitted revision; the current one when omitted. */
    revision?: number,
  ): Promise<ConfigurationCapture> {
    const root = await this.stories.readRoot(tx, storyId);
    if (!root) {
      throw new Error('story not found');
    }
    const captured = revision ?? root.currentConfigurationRevision;
    const config = await this.configurations.find(tx, storyId, captured);
    if (!config) {
      throw new Error('story configuration missing');
    }
    return {
      storyId,
      libraryId: root.libraryId,
      configurationRevision: captured,
      direction: decodeDirection(config.direction),
      storytellerPrompt: config.storytellerPrompt,
      profile: await this.readProfile(tx, config),
      references: await this.readReferences(tx, storyId, captured),
    };
  }

  private async readProfile(
    tx: Tx,
    pin: { profileId: string; profileRevisionId: string },
  ): Promise<ConfigurationCapture['profile']> {
    const profile = await this.revisions.readRevision(tx, {
      profileId: pin.profileId,
      revisionId: pin.profileRevisionId,
    });
    return {
      profileId: profile.profileId,
      revisionId: profile.revisionId,
      revision: profile.revision,
      body: profile.body,
      skillVersionIds: profile.skillVersionIds,
    };
  }

  private async readReferences(
    tx: Tx,
    storyId: string,
    revision: number,
  ): Promise<ConfigurationCapture['references']> {
    const rows = await this.configurations.listReferences(
      tx,
      storyId,
      revision,
    );
    return rows.map((r) => ({
      ...r,
      adoptionId: `${r.collectionId}@${String(r.edition)}`,
    }));
  }
}
