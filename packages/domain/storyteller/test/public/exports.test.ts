import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as root from '@offscreen/storyteller';
import * as db from '@offscreen/storyteller/db';
import * as schemas from '@offscreen/storyteller/schemas';

// Post-build check of the public surface through the package's own export map.

test('STL-1 the root exposes exactly the one service factory, the pure functions and the schemas', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'PROFILE_LIMITS',
    'builtinManifestSchema',
    'builtinReleaseDigest',
    'composeOrientation',
    'createStorytellerServices',
    'profileBodySchema',
    'profilePinSchema',
  ]);
});

test('STL-1 the factory needs no database and creates the six services with their operations', () => {
  const services = root.createStorytellerServices();
  const operations = Object.fromEntries(
    Object.entries<object>({ ...services }).map(([name, service]) => [
      name,
      Object.getOwnPropertyNames(Reflect.getPrototypeOf(service))
        .filter((method) => method !== 'constructor')
        .sort(),
    ]),
  );
  for (const [name, methods] of Object.entries({
    reading: [
      'getProfile',
      'getRevision',
      'list',
      'listHistory',
      'listSelectable',
    ],
    creation: ['clone', 'create'],
    changes: [
      'removeMember',
      'restore',
      'save',
      'setArchived',
      'setMember',
      'setVisibility',
    ],
    pins: [
      'findDefault',
      'findPin',
      'readNames',
      'readRevision',
      'requireSelectable',
    ],
    builtins: ['publish', 'readRelease', 'resolveRelease', 'setArchived'],
    erasure: ['eraseAccount'],
  })) {
    for (const method of methods) {
      assert.ok(operations[name]?.includes(method), `${name}.${method}`);
    }
  }
  // A story's skills are opened by Agents' service, not here.
  assert.ok(!operations.pins?.includes('openSkills'));
  assert.deepEqual(Object.keys(operations).sort(), [
    'builtins',
    'changes',
    'creation',
    'erasure',
    'pins',
    'reading',
  ]);
});

test('STL-1 ./db exposes exactly the six tables', () => {
  assert.deepEqual(Object.keys(db).sort(), [
    'storytellerBuiltinRelease',
    'storytellerProfile',
    'storytellerProfileMember',
    'storytellerProfileReceipt',
    'storytellerProfileRevision',
    'storytellerProfileRevisionSkill',
  ]);
});

test('STL-1 ./schemas exposes exactly the profile pin, the body bound and its limits', () => {
  assert.deepEqual(Object.keys(schemas).sort(), [
    'PROFILE_LIMITS',
    'profileBodySchema',
    'profilePinSchema',
  ]);
});
