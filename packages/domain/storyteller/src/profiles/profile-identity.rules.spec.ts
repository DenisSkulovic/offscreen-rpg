import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROFILE_ROOT_NAMESPACE,
  bodySha256,
  requestDigest,
  uuidV5,
} from './profile-identity.rules.js';

test('STL-33 the body digest is the SHA-256 hex of its UTF-8 bytes', () => {
  assert.match(bodySha256('x'), /^[0-9a-f]{64}$/);
  assert.equal(
    bodySha256('é'),
    '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
  );
});

test('STL-36 a request digest binds the action and the scope', () => {
  const scope = { profileId: 'p', expectedRevisionId: 'r' };
  assert.notEqual(
    requestDigest('save', scope),
    requestDigest('save', { ...scope, expectedRevisionId: 'r2' }),
  );
  assert.notEqual(
    requestDigest('save', { x: 1 }),
    requestDigest('restore', { x: 1 }),
  );
});

test('STL-36 STL-43 uuid v5 matches the RFC 9562 example and is deterministic', () => {
  // RFC 4122 appendix B style vector: DNS namespace, "www.example.com".
  assert.equal(
    uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com'),
    '2ed6657d-e927-568b-95e1-2665a8aea6a2',
  );
  assert.equal(
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
  );
  assert.notEqual(
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k2'),
  );
});
