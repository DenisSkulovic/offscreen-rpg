import { builtinManifestSchema } from '../../src/builtins/builtin-manifest.schema.js';

export const baseManifest = {
  key: 'novelist',
  sourceSequence: 1,
  name: 'Novelist',
  description: 'Plain third-person narration.',
  profileFile: 'PROFILE.md',
  profileByteLength: 24,
  profileBodySha256:
    '0000000000000000000000000000000000000000000000000000000000000001',
  skills: [
    {
      name: 'scene-beats',
      sourceVersion: '1',
      treeDigest:
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
    {
      name: 'voice-tags',
      sourceVersion: '1',
      treeDigest:
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    },
  ],
};

export const parseManifest = (patch: object) =>
  builtinManifestSchema.parse({ ...baseManifest, ...patch });
