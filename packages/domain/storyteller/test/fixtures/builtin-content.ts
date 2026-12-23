// Prepared built-in inputs from the real `content/storyteller` release tree, built with the
// storyteller package's own exports (no dependency on the publish tool). The built-ins carry
// no skill (STL-8), so the tests of skill storage add fixture skills of their own.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  builtinManifestSchema,
  createSkillPreparationServices,
  type PreparedBuiltinProfile,
} from '../../src/index.js';
import { memorySource, skillMd } from './skills/memory-source.js';

// build/test/fixtures -> repository root, as in postgres.ts.
const CONTENT = resolve(__dirname, '../../../../../../content/storyteller');

/** Every built-in of the release tree, in key order. */
export async function loadBuiltinContent(): Promise<PreparedBuiltinProfile[]> {
  const keys = (await readdir(join(CONTENT, 'profiles'))).sort();
  return Promise.all(
    keys.map(async (key) => {
      const dir = join(CONTENT, 'profiles', key);
      // The publication tests number their releases from 1, whatever the tree's
      // checked-in sequence.
      const manifest = {
        ...builtinManifestSchema.parse(
          JSON.parse(await readFile(join(dir, 'profile.json'), 'utf8')),
        ),
        sourceSequence: 1,
      };
      const body = await readFile(join(dir, manifest.profileFile), 'utf8');
      return { manifest, body, skills: [] };
    }),
  );
}

/** `base` with fixture skills of these names, its manifest naming them. */
export async function withFixtureSkills(
  base: PreparedBuiltinProfile,
  names: readonly string[],
): Promise<PreparedBuiltinProfile> {
  const skills = await Promise.all(
    names.map(async (name) => {
      const prepared =
        await createSkillPreparationServices().skillPreparation.prepare(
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

/** A later release of `base`; a changed body keeps the manifest's body facts true. */
export function release(
  base: PreparedBuiltinProfile,
  sourceSequence: number,
  changes: { body?: string; description?: string } = {},
): PreparedBuiltinProfile {
  const body = changes.body ?? base.body;
  return {
    skills: base.skills,
    body,
    manifest: builtinManifestSchema.parse({
      ...base.manifest,
      sourceSequence,
      profileByteLength: Buffer.byteLength(body, 'utf8'),
      profileBodySha256: createHash('sha256')
        .update(body, 'utf8')
        .digest('hex'),
      description: changes.description ?? base.manifest.description,
    }),
  };
}
