import type { Tx } from '@offscreen/db';
import type { ContentCheckService } from '../profiles/content-check.service.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { ProfileContent } from '../profiles/profile.schema.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from './builtin-identity.rules.js';
import type { BuiltinManifest } from './builtin-manifest.schema.js';
import type { BuiltinReleaseRepository } from './builtin-release.repository.js';
import type {
  PublicationContext,
  PublishBuiltinResult,
  Release,
} from './builtin.types.js';
import { decideRecordedRelease } from './publication.rules.js';

/** Records one release of a built-in: its root, its revision and the release itself. */
export class ReleaseRecordingService {
  constructor(
    private readonly profiles: Pick<
      ProfileRepository,
      'insertBuiltinRoot' | 'lock'
    >,
    private readonly releases: Pick<
      BuiltinReleaseRepository,
      'findBySequence' | 'findHighestSequence' | 'insert'
    >,
    private readonly revisions: Pick<RevisionRepository, 'findHead' | 'append'>,
    private readonly contents: Pick<
      ContentCheckService,
      'findSkillSetRefusal' | 'matchesHead'
    >,
  ) {}

  async record(
    tx: Tx,
    context: PublicationContext,
    manifest: BuiltinManifest,
    content: ProfileContent,
  ): Promise<PublishBuiltinResult> {
    const release = {
      profileId: builtinRootId(manifest.key),
      sourceSequence: manifest.sourceSequence,
      manifestDigest: builtinReleaseDigest(manifest),
    };
    // Skill versions are immutable, so checking them first means a refusal
    // never commits a new root without its first revision.
    const skillRefusal = await this.contents.findSkillSetRefusal(
      tx,
      content.skillVersionIds,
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
    return head && (await this.contents.matchesHead(tx, head, content))
      ? head.id
      : this.revisions.append(tx, {
          profileId,
          head,
          content,
          createdBy: `builtin:${operator}`,
        });
  }
}
