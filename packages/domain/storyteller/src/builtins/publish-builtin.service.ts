import type { Db } from '@offscreen/db';
import type { ProfileContent } from '../profiles/profile.schema.js';
import type { SkillPublishingService } from '../skills/skill-publishing.service.js';
import type { PreparedSkill } from '../skills/skill.types.js';
import type { BuiltinManifest } from './builtin-manifest.schema.js';
import type {
  PreparedBuiltinProfile,
  PublicationContext,
  PublishBuiltinResult,
} from './builtin.types.js';
import {
  checkPreparedRelease,
  readReleaseContent,
} from './publication.rules.js';
import type { ReleaseRecordingService } from './release-recording.service.js';
import {
  transactionFailure,
  withSqlstate,
} from './transaction-outcome.rules.js';

/** Publishes a release of a built-in profile. */
export class PublishBuiltinService {
  constructor(
    private readonly db: Db,
    private readonly skills: Pick<SkillPublishingService, 'persist'>,
    private readonly releases: Pick<ReleaseRecordingService, 'record'>,
  ) {}

  async publish(
    context: PublicationContext,
    prepared: PreparedBuiltinProfile,
  ): Promise<PublishBuiltinResult> {
    const checked = checkPreparedRelease(prepared);
    if ('refusal' in checked) {
      return { status: 'refused', code: checked.refusal };
    }
    const stored = await this.storeSkills(prepared.skills);
    if (!(stored instanceof Map)) {
      return stored;
    }
    // Before any profile write.
    const content = readReleaseContent(checked.manifest, prepared.body, stored);
    if (!content) {
      return { status: 'refused', code: 'invalid-content' };
    }
    return this.commitRelease(context, checked.manifest, content);
  }

  /**
   * Each skill version commits in its own transaction before the profile's.
   * The skill version ids by name, or the outcome that ends the publication.
   */
  private async storeSkills(
    skills: PreparedSkill[],
  ): Promise<Map<string, string> | PublishBuiltinResult> {
    const ids = new Map<string, string>();
    for (const skill of skills) {
      let outcome;
      try {
        outcome = await this.skills.persist(skill);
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
    context: PublicationContext,
    manifest: BuiltinManifest,
    content: ProfileContent,
  ): Promise<PublishBuiltinResult> {
    let completed = false;
    try {
      return await this.db.transaction(async (tx) => {
        const result = await this.releases.record(
          tx,
          context,
          manifest,
          content,
        );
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
}
