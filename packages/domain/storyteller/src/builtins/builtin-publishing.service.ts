import type { Db, Tx } from '@offscreen/db';
import {
  decideSkillSetRefusal,
  isHeadContent,
} from '../profiles/content.rules.js';
import type { ProfileContent } from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import type { SkillPublishingService } from '../skills/skill-publishing.service.js';
import type { PreparedSkill } from '../skills/skill.types.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from './builtin-identity.rules.js';
import type { BuiltinManifest } from './builtin-manifest.schema.js';
import type { BuiltinReleaseRepository } from './builtin-release.repository.js';
import type {
  BuiltinReleasePin,
  PreparedBuiltinProfile,
  PublicationContext,
  PublishBuiltinResult,
  Release,
  SetBuiltinAvailabilityResult,
} from './builtin.types.js';
import {
  checkPreparedRelease,
  decideAvailabilityChange,
  decideRecordedRelease,
  readReleaseContent,
} from './publication.rules.js';
import {
  transactionFailure,
  withSqlstate,
} from './transaction-outcome.rules.js';

/** The built-in profiles: publishing a release, reading releases, archive and restore. */
export class BuiltinPublishingService {
  constructor(
    private readonly skills: Pick<SkillPublishingService, 'persist'>,
    private readonly profiles: Pick<
      ProfileRepository,
      'insertBuiltinRoot' | 'lock' | 'setBuiltinArchived'
    >,
    private readonly revisions: Pick<
      RevisionRepository,
      'findHead' | 'append' | 'listSkillIds' | 'listSkillNames'
    >,
    private readonly releases: BuiltinReleaseRepository,
  ) {}

  async publish(
    db: Db,
    context: PublicationContext,
    prepared: PreparedBuiltinProfile,
  ): Promise<PublishBuiltinResult> {
    const checked = checkPreparedRelease(prepared);
    if ('refusal' in checked) {
      return { status: 'refused', code: checked.refusal };
    }
    const stored = await this.storeSkills(db, prepared.skills);
    if (!(stored instanceof Map)) {
      return stored;
    }
    // Before any profile write.
    const content = readReleaseContent(checked.manifest, prepared.body, stored);
    if (!content) {
      return { status: 'refused', code: 'invalid-content' };
    }
    return this.commitRelease(db, context, {
      manifest: checked.manifest,
      content,
    });
  }

  /**
   * Archives or restores a built-in root without touching revisions or releases.
   * The caller\'s database credential is the authority; this records no actor.
   */
  async setArchived(
    db: Db,
    key: string,
    archived: boolean,
  ): Promise<SetBuiltinAvailabilityResult> {
    let completed = false;
    try {
      return await db.transaction(async (tx) => {
        const result = await this.changeRoot(tx, key, archived);
        completed = true;
        return result;
      });
    } catch (error) {
      const { settled, failure } = transactionFailure(error, completed);
      return settled
        ? { status: 'not-changed', failure }
        : { status: 'unknown', failure };
    }
  }

  /** The release recorded for a key and sequence, whatever its digest. */
  readRelease(db: Db, key: string, sourceSequence: number) {
    return this.releases.findByKey(db, key, sourceSequence);
  }

  /** Exact release lookup: the pin only under the same manifest digest. */
  async resolveRelease(
    db: Db,
    input: {
      key: string;
      sourceSequence: number;
      digest: string;
    },
  ): Promise<BuiltinReleasePin | undefined> {
    const row = await this.readRelease(db, input.key, input.sourceSequence);
    return row?.manifestDigest === input.digest
      ? { profileId: row.profileId, revisionId: row.revisionId }
      : undefined;
  }

  /**
   * Each skill version commits in its own transaction before the profile's.
   * The skill version ids by name, or the outcome that ends the publication.
   */
  private async storeSkills(
    db: Db,
    skills: PreparedSkill[],
  ): Promise<Map<string, string> | PublishBuiltinResult> {
    const ids = new Map<string, string>();
    for (const skill of skills) {
      let outcome;
      try {
        outcome = await this.skills.persist(db, skill);
      } catch (error) {
        return {
          status: 'not-published',
          failure: withSqlstate(
            { operation: 'skill', skill: skill.name } as const,
            error,
          ),
        };
      }
      if (outcome.status === 'refused') {
        return outcome.path === undefined
          ? { status: 'refused', code: outcome.code }
          : { status: 'refused', code: outcome.code, path: outcome.path };
      }
      ids.set(outcome.name, outcome.skillVersionId);
    }
    return ids;
  }

  private async commitRelease(
    db: Db,
    context: PublicationContext,
    release: { manifest: BuiltinManifest; content: ProfileContent },
  ): Promise<PublishBuiltinResult> {
    let completed = false;
    try {
      return await db.transaction(async (tx) => {
        const result = await this.recordRelease(tx, context, release);
        completed = true;
        return result;
      });
    } catch (error) {
      const { settled, failure } = transactionFailure(error, completed);
      return {
        status: settled ? 'not-published' : 'unknown',
        failure: { operation: 'profile', ...failure },
      };
    }
  }
  /** Records one release of a built-in: its root, its revision and the release itself. */
  private async recordRelease(
    tx: Tx,
    context: PublicationContext,
    {
      manifest,
      content,
    }: { manifest: BuiltinManifest; content: ProfileContent },
  ): Promise<PublishBuiltinResult> {
    const release = {
      profileId: builtinRootId(manifest.key),
      sourceSequence: manifest.sourceSequence,
      manifestDigest: builtinReleaseDigest(manifest),
    };
    // Skill versions are immutable, so checking them first means a refusal
    // never commits a new root without its first revision.
    const skillRefusal = decideSkillSetRefusal(
      content.skillVersionIds.length,
      await this.revisions.listSkillNames(tx, content.skillVersionIds),
    );
    if (skillRefusal) {
      return { status: 'refused', code: skillRefusal };
    }
    if (!(await this.holdRoot(tx, release.profileId, manifest.key))) {
      return { status: 'refused', code: 'integrity' };
    }
    const earlier = await this.findEarlierOutcome(tx, release);
    if (earlier) {
      return earlier;
    }
    const revisionId = await this.saveRevision(
      tx,
      release.profileId,
      content,
      context.operator,
    );
    await this.releases.insert(tx, {
      ...release,
      revisionId,
      operator: context.operator,
      sourceRef: context.sourceRef,
    });
    return { status: 'published', ...release, revisionId };
  }

  /** Creates the root if it is new and locks it; false when the key's root is another. */
  private async holdRoot(
    tx: Tx,
    profileId: string,
    key: string,
  ): Promise<boolean> {
    // A root already holding this key under another id makes the insert a
    // no-op (unique builtin_key), so the lock below finds no root.
    await this.profiles.insertBuiltinRoot(tx, profileId, key);
    const root = await this.profiles.lock(tx, profileId, 'update');
    return root?.kind === 'builtin' && root.builtinKey === key;
  }

  /** The same sequence replays or conflicts; an unrecorded one not above the highest is stale. */
  private async findEarlierOutcome(
    tx: Tx,
    release: Omit<Release, 'revisionId'>,
  ): Promise<PublishBuiltinResult | undefined> {
    const { profileId, sourceSequence } = release;
    const recorded = await this.releases.findBySequence(
      tx,
      profileId,
      sourceSequence,
    );
    if (recorded) {
      return decideRecordedRelease(release, recorded);
    }
    const highest = await this.releases.findHighestSequence(tx, profileId);
    return sourceSequence <= highest
      ? { status: 'refused', code: 'stale' }
      : undefined;
  }

  /** Unchanged content records the release against the existing head. */
  private async saveRevision(
    tx: Tx,
    profileId: string,
    content: ProfileContent,
    operator: string,
  ): Promise<string> {
    const head = await this.revisions.findHead(tx, profileId);
    return head &&
      isHeadContent(
        head,
        await this.revisions.listSkillIds(tx, head.id),
        content,
      )
      ? head.id
      : this.revisions.append(tx, {
          profileId,
          head,
          content,
          createdBy: `builtin:${operator}`,
        });
  }

  private async changeRoot(
    tx: Tx,
    key: string,
    archived: boolean,
  ): Promise<SetBuiltinAvailabilityResult> {
    const profileId = builtinRootId(key);
    const root = await this.profiles.lock(tx, profileId, 'update');
    const decision = decideAvailabilityChange(root, {
      profileId,
      key,
      archived,
    });
    if (decision === 'not-found' || decision === 'integrity') {
      return { status: 'refused', code: decision };
    }
    if (decision === 'change') {
      await this.profiles.setBuiltinArchived(tx, profileId, archived);
    }
    return {
      status: 'ok',
      profileId,
      archived,
      changed: decision === 'change',
    };
  }
}
