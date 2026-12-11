import { createHash } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  builtinManifestSchema,
  builtinReleaseDigest,
  prepareSkill,
  PROFILE_LIMITS,
  profileBodySchema,
  type BuiltinManifest,
  type PreparedBuiltinProfile,
} from '@offscreen/storyteller';
import {
  ReleaseValidationError,
  decodeUtf8Fatal,
  readBoundedBytes,
} from './read-bounded.js';

const MAX_MANIFEST_JSON_BYTES = 64 * 1024;

export type ValidatedProfile = PreparedBuiltinProfile & {
  manifestDigest: string;
};

export interface ValidateSuccess {
  ok: true;
  profiles: ValidatedProfile[];
}

export interface ValidateFailure {
  ok: false;
  error: ReleaseValidationError | Error;
}

export async function validateReleaseTree(
  rootDir: string,
): Promise<ValidateSuccess | ValidateFailure> {
  try {
    const root = await realpath(rootDir);
    const profilesDir = join(root, 'profiles');
    const skillsDir = join(root, 'skills');
    if (
      !(await lstat(profilesDir)).isDirectory() ||
      (await realpath(profilesDir)) !== profilesDir
    ) {
      throw new ReleaseValidationError(
        'unsafe-source-path',
        'profiles must be a contained directory',
      );
    }
    const profileEntries = await readdir(profilesDir, { withFileTypes: true });
    if (profileEntries.some((entry) => entry.isSymbolicLink())) {
      throw new ReleaseValidationError(
        'unsafe-source-path',
        'profile directories must not be symbolic links',
      );
    }
    const profileDirs = profileEntries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    if (profileDirs.length === 0) {
      throw new ReleaseValidationError(
        'no-profiles',
        'no profile directories found',
      );
    }

    const seenSkillNames = new Set<string>();
    const preparedSkillsByName = new Map<
      string,
      PreparedBuiltinProfile['skills'][number]
    >();
    const skillSource = new LocalSkillSource({ basePath: skillsDir });

    const skillDirs = (await readdir(skillsDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    for (const skillDirName of skillDirs) {
      const prepared = await prepareSkill(skillSource, skillDirName);
      if (prepared.status === 'refused') {
        throw new ReleaseValidationError(
          'skill-refused',
          `skill ${skillDirName}: ${prepared.code}`,
        );
      }
      if (prepared.skill.name !== skillDirName) {
        throw new ReleaseValidationError(
          'skill-name-mismatch',
          `skill directory ${skillDirName} does not match prepared name ${prepared.skill.name}`,
        );
      }
      for (const blob of prepared.skill.blobs as { content: string }[]) {
        if (blob.content.includes('\0')) {
          throw new ReleaseValidationError(
            'nul-byte',
            `skill ${skillDirName} contains a NUL byte`,
          );
        }
      }
      if (seenSkillNames.has(prepared.skill.name)) {
        throw new ReleaseValidationError(
          'duplicate-skill',
          `duplicate skill name ${prepared.skill.name}`,
        );
      }
      seenSkillNames.add(prepared.skill.name);
      preparedSkillsByName.set(
        prepared.skill.name,
        prepared.skill,
      );
    }

    const profiles: ValidatedProfile[] = [];

    for (const profileKey of profileDirs) {
      const profileDir = join(profilesDir, profileKey);
      const manifestBytes = await readBoundedBytes(
        profileDir,
        'profile.json',
        MAX_MANIFEST_JSON_BYTES,
      );
      const manifestText = decodeUtf8Fatal(manifestBytes, 'strip');
      let manifestRaw: unknown;
      try {
        manifestRaw = JSON.parse(manifestText);
      } catch {
        throw new ReleaseValidationError(
          'invalid-manifest',
          `profile ${profileKey}: manifest is not JSON`,
        );
      }
      const manifest = builtinManifestSchema.parse(
        manifestRaw,
      );
      if (manifest.key !== profileKey) {
        throw new ReleaseValidationError(
          'key-mismatch',
          `profile directory ${profileKey} does not match manifest key ${manifest.key}`,
        );
      }

      const bodyBytes = await readBoundedBytes(
        profileDir,
        manifest.profileFile,
        PROFILE_LIMITS.bodyBytes,
      );
      const body = decodeUtf8Fatal(bodyBytes, 'keep');
      if (!profileBodySchema.safeParse(body).success) {
        throw new ReleaseValidationError(
          'invalid-profile-body',
          `profile ${profileKey}: body must be nonblank, well-formed text`,
        );
      }
      if (bodyBytes.length !== manifest.profileByteLength) {
        throw new ReleaseValidationError(
          'body-length-mismatch',
          `profile ${profileKey}: body length does not match manifest`,
        );
      }
      const bodySha = createHash('sha256').update(bodyBytes).digest('hex');
      if (bodySha !== manifest.profileBodySha256) {
        throw new ReleaseValidationError(
          'body-sha-mismatch',
          `profile ${profileKey}: body SHA does not match manifest`,
        );
      }

      const skills = [];
      for (const entry of manifest.skills) {
        const prepared = preparedSkillsByName.get(entry.name);
        if (!prepared) {
          throw new ReleaseValidationError(
            'missing-skill',
            `profile ${profileKey}: skill ${entry.name} is not prepared`,
          );
        }
        if (prepared.name !== entry.name) {
          throw new ReleaseValidationError(
            'skill-name-mismatch',
            `profile ${profileKey}: manifest skill ${entry.name} name mismatch`,
          );
        }
        if (prepared.digest !== entry.treeDigest) {
          throw new ReleaseValidationError(
            'tree-digest-mismatch',
            `profile ${profileKey}: skill ${entry.name} treeDigest does not match prepared digest`,
          );
        }
        skills.push(prepared);
      }

      const manifestDigest = builtinReleaseDigest(manifest);
      profiles.push({ manifest, body, skills, manifestDigest });
    }

    return { ok: true, profiles };
  } catch (error) {
    let normalized: Error;
    if (error instanceof ReleaseValidationError) {
      normalized = error;
    } else if (error instanceof Error) {
      normalized = error;
    } else {
      normalized = new Error(String(error));
    }
    return {
      ok: false,
      error: normalized,
    };
  }
}
