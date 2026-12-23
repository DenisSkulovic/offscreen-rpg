import { createHash } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  builtinManifestSchema,
  builtinReleaseDigest,
  createSkillPreparationServices,
  PROFILE_LIMITS,
  profileBodySchema,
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

type PreparedSkill = PreparedBuiltinProfile['skills'][number];

function fail(code: string, message: string): never {
  throw new ReleaseValidationError(code, message);
}

async function listProfileDirs(profilesDir: string): Promise<string[]> {
  if (
    !(await lstat(profilesDir)).isDirectory() ||
    (await realpath(profilesDir)) !== profilesDir
  ) {
    fail('unsafe-source-path', 'profiles must be a contained directory');
  }
  const entries = await readdir(profilesDir, { withFileTypes: true });
  if (entries.some((entry) => entry.isSymbolicLink())) {
    fail(
      'unsafe-source-path',
      'profile directories must not be symbolic links',
    );
  }
  const names = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (names.length === 0) {
    fail('no-profiles', 'no profile directories found');
  }
  return names;
}

/** A release tree whose built-ins carry no skill has no skills folder (STL-8). */
async function entriesOrNone(dir: string) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function prepareAllSkills(
  skillsDir: string,
): Promise<Map<string, PreparedSkill>> {
  const byName = new Map<string, PreparedSkill>();
  const { skillPreparation } = createSkillPreparationServices();
  const skillSource = new LocalSkillSource({ basePath: skillsDir });
  const skillDirs = (await entriesOrNone(skillsDir))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  for (const skillDirName of skillDirs) {
    const prepared = await skillPreparation.prepare(skillSource, skillDirName);
    if (prepared.status === 'refused') {
      fail('skill-refused', `skill ${skillDirName}: ${prepared.code}`);
    }
    const { skill } = prepared;
    if (skill.name !== skillDirName) {
      fail(
        'skill-name-mismatch',
        `skill directory ${skillDirName} does not match prepared name ${skill.name}`,
      );
    }
    if ((skill.blobs as { content: string }[]).some(hasNul)) {
      fail('nul-byte', `skill ${skillDirName} contains a NUL byte`);
    }
    if (byName.has(skill.name)) {
      fail('duplicate-skill', `duplicate skill name ${skill.name}`);
    }
    byName.set(skill.name, skill);
  }
  return byName;
}

const hasNul = (blob: { content: string }): boolean =>
  blob.content.includes('\0');

async function readManifest(profileDir: string, profileKey: string) {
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
    fail('invalid-manifest', `profile ${profileKey}: manifest is not JSON`);
  }
  const manifest = builtinManifestSchema.parse(manifestRaw);
  if (manifest.key !== profileKey) {
    fail(
      'key-mismatch',
      `profile directory ${profileKey} does not match manifest key ${manifest.key}`,
    );
  }
  return manifest;
}

type Manifest = Awaited<ReturnType<typeof readManifest>>;

async function readBody(
  profileDir: string,
  profileKey: string,
  manifest: Manifest,
): Promise<string> {
  const bodyBytes = await readBoundedBytes(
    profileDir,
    manifest.profileFile,
    PROFILE_LIMITS.bodyBytes,
  );
  const body = decodeUtf8Fatal(bodyBytes, 'keep');
  if (!profileBodySchema.safeParse(body).success) {
    fail(
      'invalid-profile-body',
      `profile ${profileKey}: body must be nonblank, well-formed text`,
    );
  }
  if (bodyBytes.length !== manifest.profileByteLength) {
    fail(
      'body-length-mismatch',
      `profile ${profileKey}: body length does not match manifest`,
    );
  }
  const bodySha = createHash('sha256').update(bodyBytes).digest('hex');
  if (bodySha !== manifest.profileBodySha256) {
    fail(
      'body-sha-mismatch',
      `profile ${profileKey}: body SHA does not match manifest`,
    );
  }
  return body;
}

function resolveSkill(
  profileKey: string,
  entry: Manifest['skills'][number],
  preparedSkillsByName: Map<string, PreparedSkill>,
): PreparedSkill {
  const prepared = preparedSkillsByName.get(entry.name);
  if (!prepared) {
    fail(
      'missing-skill',
      `profile ${profileKey}: skill ${entry.name} is not prepared`,
    );
  }
  if (prepared.name !== entry.name) {
    fail(
      'skill-name-mismatch',
      `profile ${profileKey}: manifest skill ${entry.name} name mismatch`,
    );
  }
  if (prepared.digest !== entry.treeDigest) {
    fail(
      'tree-digest-mismatch',
      `profile ${profileKey}: skill ${entry.name} treeDigest does not match prepared digest`,
    );
  }
  return prepared;
}

async function validateProfile(
  profilesDir: string,
  profileKey: string,
  preparedSkillsByName: Map<string, PreparedSkill>,
): Promise<ValidatedProfile> {
  const profileDir = join(profilesDir, profileKey);
  const manifest = await readManifest(profileDir, profileKey);
  const body = await readBody(profileDir, profileKey, manifest);
  const skills = manifest.skills.map((entry) =>
    resolveSkill(profileKey, entry, preparedSkillsByName),
  );
  return {
    manifest,
    body,
    skills,
    manifestDigest: builtinReleaseDigest(manifest),
  };
}

export async function validateReleaseTree(
  rootDir: string,
): Promise<ValidateSuccess | ValidateFailure> {
  try {
    const root = await realpath(rootDir);
    const profilesDir = join(root, 'profiles');
    const profileDirs = await listProfileDirs(profilesDir);
    const preparedSkillsByName = await prepareAllSkills(join(root, 'skills'));
    const profiles: ValidatedProfile[] = [];
    for (const profileKey of profileDirs) {
      profiles.push(
        await validateProfile(profilesDir, profileKey, preparedSkillsByName),
      );
    }
    return { ok: true, profiles };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}
