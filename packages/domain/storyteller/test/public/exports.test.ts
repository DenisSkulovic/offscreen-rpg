import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as root from '@offscreen/storyteller';
import * as db from '@offscreen/storyteller/db';
import * as schemas from '@offscreen/storyteller/schemas';

// Post-build check of the public surface through the package's own export map.
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();

test('STL-1 the root exposes exactly the one service factory, the pure functions and the schemas', () => {
  assert.deepEqual(exportsOf(root), [
    'PROFILE_LIMITS',
    'builtinManifestSchema',
    'builtinReleaseDigest',
    'composeOrientation',
    'createStorytellerServices',
    'profileBodySchema',
    'profilePinSchema',
    'sqlstateOf',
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
      'openSkills',
      'readRevision',
      'requireSelectable',
    ],
    builtins: ['publish', 'readRelease', 'resolveRelease', 'setArchived'],
    skills: ['persist', 'prepare', 'publish'],
  })) {
    for (const method of methods) {
      assert.ok(operations[name]?.includes(method), `${name}.${method}`);
    }
  }
  assert.deepEqual(Object.keys(operations).sort(), [
    'builtins',
    'changes',
    'creation',
    'pins',
    'reading',
    'skills',
  ]);
});

test('STL-2 ./db exposes exactly the eight tables', () => {
  assert.deepEqual(exportsOf(db), [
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

test('STL-3 ./schemas exposes exactly the profile pin, the body bound and its limits', () => {
  assert.deepEqual(exportsOf(schemas), [
    'PROFILE_LIMITS',
    'profileBodySchema',
    'profilePinSchema',
  ]);
});
