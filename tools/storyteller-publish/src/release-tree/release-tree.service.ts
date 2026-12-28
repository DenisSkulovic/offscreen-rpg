import { join } from 'node:path';
import { LocalSkillSource } from '@mastra/core/workspace';
import type { SkillService } from '@offscreen/agents/skills';
import {
  builtinReleaseDigest,
  PROFILE_LIMITS,
  type PreparedBuiltinProfile,
} from '@offscreen/storyteller';
import {
  addSkill,
  declaredSkill,
  matchingBody,
  parseManifest,
  requireProfiles,
} from './release-tree.rules.js';
import type {
  ReleaseTreeResult,
  ValidatedProfile,
} from './release-tree.types.js';
import type { SourceFileClient } from './source-file.client.js';

const MAX_MANIFEST_BYTES = 64 * 1024;

type PreparedSkills = Map<string, PreparedBuiltinProfile['skills'][number]>;

/** Reads a content folder and proves that it matches its manifests. */
export class ReleaseTreeService {
  constructor(
    private readonly files: SourceFileClient,
    private readonly skills: Pick<SkillService, 'prepare'>,
  ) {}

  async read(rootDir: string): Promise<ReleaseTreeResult> {
    try {
      const root = await this.files.canonicalPath(rootDir);
      const profilesDir = join(root, 'profiles');
      const profileKeys = requireProfiles(
        await this.files.listContainedFolders(profilesDir),
      );
      const skills = await this.prepareSkills(join(root, 'skills'));
      const profiles: ValidatedProfile[] = [];
      for (const profileKey of profileKeys) {
        profiles.push(await this.readProfile(profilesDir, profileKey, skills));
      }
      return { ok: true, profiles };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  }

  /** A release tree whose built-ins carry no skill has no skills folder (STL-8). */
  private async prepareSkills(skillsDir: string): Promise<PreparedSkills> {
    const byName: PreparedSkills = new Map();
    const source = new LocalSkillSource({ basePath: skillsDir });
    for (const folder of await this.files.listFoldersIfPresent(skillsDir)) {
      addSkill(byName, folder, await this.skills.prepare(source, folder));
    }
    return byName;
  }

  private async readProfile(
    profilesDir: string,
    profileKey: string,
    prepared: PreparedSkills,
  ): Promise<ValidatedProfile> {
    const profileDir = join(profilesDir, profileKey);
    const manifest = parseManifest(
      await this.files.readBoundedBytes(
        profileDir,
        'profile.json',
        MAX_MANIFEST_BYTES,
      ),
      profileKey,
    );
    const body = matchingBody(
      await this.files.readBoundedBytes(
        profileDir,
        manifest.profileFile,
        PROFILE_LIMITS.bodyBytes,
      ),
      profileKey,
      manifest,
    );
    const skills = manifest.skills.map((entry) =>
      declaredSkill(profileKey, entry, prepared),
    );
    return {
      manifest,
      body,
      skills,
      manifestDigest: builtinReleaseDigest(manifest),
    };
  }
}
