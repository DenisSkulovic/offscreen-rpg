// Prepared built-in inputs from the real `content/storyteller` release tree, built with the
// storyteller package's own exports (no dependency on the publish tool).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  builtinManifestSchema,
  prepareSkill,
  type PreparedBuiltinProfile,
} from '../../src/index.js';

// build/test/fixtures -> repository root, as in postgres.ts.
const CONTENT = resolve(__dirname, '../../../../../../content/storyteller');

/** Every built-in of the release tree, in key order. */
export async function loadBuiltinContent(): Promise<PreparedBuiltinProfile[]> {
  const source = new LocalSkillSource({ basePath: join(CONTENT, 'skills') });
  const keys = (await readdir(join(CONTENT, 'profiles'))).sort();
  return Promise.all(
    keys.map(async (key) => {
      const dir = join(CONTENT, 'profiles', key);
      const manifest = builtinManifestSchema.parse(
        JSON.parse(await readFile(join(dir, 'profile.json'), 'utf8')),
      );
      const body = await readFile(join(dir, manifest.profileFile), 'utf8');
      const skills = await Promise.all(
        manifest.skills.map(async (entry) => {
          const prepared = await prepareSkill(source, entry.name);
          assert.equal(prepared.status, 'prepared', entry.name);
          if (prepared.status !== 'prepared') {
            throw new Error('unreachable');
          }
          assert.equal(prepared.skill.digest, entry.treeDigest, entry.name);
          return prepared.skill;
        }),
      );
      return { manifest, body, skills };
    }),
  );
}

/** A later release of `base`; a changed body keeps the manifest's body facts true. */
export function release(
  base: PreparedBuiltinProfile,
  sourceSequence: number,
  changes: {
    body?: string;
    creativeDefaults?: PreparedBuiltinProfile['manifest']['creativeDefaults'];
  } = {},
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
      creativeDefaults:
        changes.creativeDefaults === undefined
          ? base.manifest.creativeDefaults
          : changes.creativeDefaults,
    }),
  };
}
