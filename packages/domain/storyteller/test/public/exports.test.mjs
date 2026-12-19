import assert from 'node:assert/strict';
import { test } from 'node:test';
import root from '@offscreen/storyteller';
import db from '@offscreen/storyteller/db';
import schemas from '@offscreen/storyteller/schemas';

// Post-build check of the public surface through the package's own export map. The package
// is CommonJS, so each default import is the whole module.

test('STL-1 the root exposes exactly the profile, release and skill operations', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'PROFILE_LIMITS',
    'builtinManifestSchema',
    'builtinReleaseDigest',
    'cloneProfile',
    'composeOrientation',
    'createProfile',
    'defaultProfile',
    'getProfile',
    'getProfileRevision',
    'listProfileHistory',
    'listProfiles',
    'listSelectableProfiles',
    'prepareSkill',
    'profileBodySchema',
    'profilePinSchema',
    'publishBuiltinProfile',
    'publishSkill',
    'readProfileRevision',
    'readRelease',
    'readRevisionPin',
    'removeProfileMember',
    'requireSelectableProfileInTransaction',
    'resolveBuiltinRelease',
    'restoreProfile',
    'saveProfile',
    'setBuiltinAvailability',
    'setProfileAvailability',
    'setProfileMember',
    'setProfileVisibility',
    'skillSourceFor',
    'sqlstateOf',
    'writerFacingSettingsSchema',
  ]);
});

test('STL-2 ./db exposes exactly the eight tables', () => {
  assert.deepEqual(Object.keys(db).sort(), [
    'skillBlob',
    'skillVersion',
    'storytellerBuiltinRelease',
    'storytellerProfile',
    'storytellerProfileMember',
    'storytellerProfileReceipt',
    'storytellerProfileRevision',
    'storytellerProfileRevisionSkill',
  ]);
});

test('STL-3 ./schemas exposes exactly the three browser-safe definitions', () => {
  assert.deepEqual(Object.keys(schemas).sort(), [
    'canonicalCreativeDefaults',
    'profilePinSchema',
    'writerFacingSettingsSchema',
  ]);
});
