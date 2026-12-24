// Prepared built-in releases, as the publish tool hands them to the package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  builtinManifestSchema,
  createStorytellerServices,
  type PreparedBuiltinProfile,
} from '../../src/index.js';
import { memorySource, skillMd } from './skills/memory-source.js';

/** A release of the built-in `key` whose manifest is true of its body; it has no skill. */
export const builtin = (
  key: string,
  { sourceSequence = 1, body = `You are the ${key}.\n` } = {},
): PreparedBuiltinProfile => ({
  body,
  skills: [],
  manifest: builtinManifestSchema.parse({
    key,
    sourceSequence,
    name: key,
    description: `The ${key} of a test`,
    profileFile: 'PROFILE.md',
    profileByteLength: Buffer.byteLength(body),
    profileBodySha256: createHash('sha256').update(body).digest('hex'),
    skills: [],
  }),
});

/** `base` with fixture skills of these names, its manifest naming them. */
export async function withFixtureSkills(
  base: PreparedBuiltinProfile,
  names: readonly string[],
): Promise<PreparedBuiltinProfile> {
  const skills = await Promise.all(
    names.map(async (name) => {
      const prepared = await createStorytellerServices().skills.prepare(
        memorySource({ [`${name}/SKILL.md`]: skillMd(name) }),
        name,
      );
      assert.ok(prepared.status === 'prepared', name);
      return prepared.skill;
    }),
  );
  return {
    ...base,
    skills,
    manifest: builtinManifestSchema.parse({
      ...base.manifest,
      skills: skills.map(({ name, digest }) => ({
        name,
        sourceVersion: '1',
        treeDigest: digest,
      })),
    }),
  };
}
