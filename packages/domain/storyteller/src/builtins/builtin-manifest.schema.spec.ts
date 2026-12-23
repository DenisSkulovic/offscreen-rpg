import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseManifest, parseManifest } from '../../test/fixtures/manifest.js';
import { profileContentSchema } from '../profiles/profile.schema.js';
import { builtinManifestSchema } from './builtin-manifest.schema.js';

const manifest = (patch: object) =>
  builtinManifestSchema.safeParse({ ...baseManifest, ...patch });
const ok = (patch: object) => manifest(patch).success;
const skill = (name: string, patch: object = {}) => ({
  name,
  sourceVersion: '1',
  treeDigest: 'a'.repeat(64),
  ...patch,
});

test('STL-25 the manifest schema is strict', () => {
  assert.throws(() => parseManifest({ extra: true }));
  assert.ok(!ok({ skills: [skill('a', { extra: true })] }));
});

test('STL-8 a release may carry no skill and no creative defaults', () => {
  assert.ok(manifest({ skills: [] }).success);
  assert.ok(!manifest({ creativeDefaults: null }).success);
});

test('STL-25 manifest and custom content share name and description rules', () => {
  const custom = (patch: object) =>
    profileContentSchema.safeParse({
      name: 'Novelist',
      description: '',
      body: 'Narrate.',
      ...patch,
    });
  for (const patch of [
    { name: 'a\0b' },
    { name: '  ' },
    { name: 'n'.repeat(121) },
    { description: 'd'.repeat(513) },
  ]) {
    assert.equal(manifest(patch).success, false, JSON.stringify(patch));
    assert.equal(custom(patch).success, false, JSON.stringify(patch));
  }
});

test('STL-23 a source sequence is 1 to 2147483646', () => {
  assert.ok(ok({ sourceSequence: 1 }));
  assert.ok(ok({ sourceSequence: 2_147_483_646 }));
  for (const sourceSequence of [0, 2_147_483_647, 1.5]) {
    assert.ok(!ok({ sourceSequence }), String(sourceSequence));
  }
});

test('STL-25 STL-44 a manifest names at most 8 skills, each once, by a skill name and a tree digest', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => skill(`s${String(i)}`));
  assert.ok(ok({ skills: many(8) }));
  assert.ok(!ok({ skills: many(9) }));
  assert.ok(!ok({ skills: [skill('a'), skill('a')] }));
  assert.ok(!ok({ skills: [skill('A')] }));
  assert.ok(!ok({ skills: [skill('a', { treeDigest: 'a'.repeat(63) })] }));
  assert.ok(!ok({ skills: [skill('a', { sourceVersion: '' })] }));
  assert.ok(!ok({ skills: [skill('a', { sourceVersion: 'x\0' })] }));
});

test('STL-25 the key, body facts and profile file are bounded', () => {
  assert.ok(ok({ profileByteLength: 8192 }));
  assert.ok(!ok({ profileByteLength: 8193 }));
  assert.ok(!ok({ profileByteLength: 0 }));
  assert.ok(!ok({ profileBodySha256: 'A'.repeat(64) }));
  assert.ok(!ok({ key: 'No velist' }));
  assert.ok(!ok({ profileFile: '' }));
});
