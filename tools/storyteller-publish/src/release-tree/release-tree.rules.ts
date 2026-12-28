import type { SkillService } from '@offscreen/agents/skills';
import { createHash } from 'node:crypto';
import {
  builtinManifestSchema,
  profileBodySchema,
  type BuiltinManifest,
  type PreparedBuiltinProfile,
} from '@offscreen/storyteller';
import { ReleaseValidationError } from './release-tree.errors.js';

type PreparedSkill = PreparedBuiltinProfile['skills'][number];
type SkillPreparation = Awaited<ReturnType<SkillService['prepare']>>;

const stripBom = new TextDecoder('utf-8', { fatal: true });
const keepBom = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function fail(code: string, message: string): never {
  throw new ReleaseValidationError(code, message);
}

/**
 * Strict UTF-8 decoding. A profile body keeps a leading BOM so its text
 * re-encodes to the exact reviewed bytes; JSON drops it.
 */
export function decodeUtf8Fatal(bytes: Buffer, bom: 'keep' | 'strip'): string {
  if (bytes.includes(0)) {
    fail('nul-byte', 'file contains a NUL byte');
  }
  try {
    return (bom === 'keep' ? keepBom : stripBom).decode(bytes);
  } catch {
    fail('invalid-utf8', 'file is not valid UTF-8');
  }
}

export function requireProfiles(names: string[]): string[] {
  if (names.length === 0) {
    fail('no-profiles', 'no profile directories found');
  }
  return names;
}

/** The manifest of the profile folder that holds it. */
export function parseManifest(
  bytes: Buffer,
  profileKey: string,
): BuiltinManifest {
  const text = decodeUtf8Fatal(bytes, 'strip');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    fail('invalid-manifest', `profile ${profileKey}: manifest is not JSON`);
  }
  const manifest = builtinManifestSchema.parse(raw);
  if (manifest.key !== profileKey) {
    fail(
      'key-mismatch',
      `profile directory ${profileKey} does not match manifest key ${manifest.key}`,
    );
  }
  return manifest;
}

/** The body text, when its bytes are what the manifest declares. */
export function matchingBody(
  bytes: Buffer,
  profileKey: string,
  manifest: BuiltinManifest,
): string {
  const body = decodeUtf8Fatal(bytes, 'keep');
  if (!profileBodySchema.safeParse(body).success) {
    fail(
      'invalid-profile-body',
      `profile ${profileKey}: body must be nonblank, well-formed text`,
    );
  }
  if (bytes.length !== manifest.profileByteLength) {
    fail(
      'body-length-mismatch',
      `profile ${profileKey}: body length does not match manifest`,
    );
  }
  const bodySha = createHash('sha256').update(bytes).digest('hex');
  if (bodySha !== manifest.profileBodySha256) {
    fail(
      'body-sha-mismatch',
      `profile ${profileKey}: body SHA does not match manifest`,
    );
  }
  return body;
}

/** The prepared skill of one skill folder, added under its own name. */
export function addSkill(
  byName: Map<string, PreparedSkill>,
  folder: string,
  prepared: SkillPreparation,
): void {
  if (prepared.status === 'refused') {
    fail('skill-refused', `skill ${folder}: ${prepared.code}`);
  }
  const { skill } = prepared;
  if (skill.name !== folder) {
    fail(
      'skill-name-mismatch',
      `skill directory ${folder} does not match prepared name ${skill.name}`,
    );
  }
  if (skill.blobs.some((blob) => blob.content.includes('\0'))) {
    fail('nul-byte', `skill ${folder} contains a NUL byte`);
  }
  if (byName.has(skill.name)) {
    fail('duplicate-skill', `duplicate skill name ${skill.name}`);
  }
  byName.set(skill.name, skill);
}

/** The prepared skill a manifest entry declares. */
export function declaredSkill(
  profileKey: string,
  entry: BuiltinManifest['skills'][number],
  byName: Map<string, PreparedSkill>,
): PreparedSkill {
  const prepared = byName.get(entry.name);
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
