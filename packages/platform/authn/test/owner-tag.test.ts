import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from '../src/owner-tag.js';
import { resolveSession } from '../src/session.js';

const key = deriveOwnerTagKey('owner-tag-placeholder-secret-1234567890ab');
const tag = deriveOwnerTag(key, 'u1', 's1');

test('the tag has the versioned shape and is deterministic', () => {
  assert.match(tag, /^v1\.player\.[0-9a-f]{64}$/);
  assert.equal(tag, deriveOwnerTag(key, 'u1', 's1'));
  assert.equal(key.length, 32);
});

test('another session, user or secret changes the tag', () => {
  assert.notEqual(tag, deriveOwnerTag(key, 'u1', 's2'));
  assert.notEqual(tag, deriveOwnerTag(key, 'u2', 's1'));
  assert.notEqual(
    tag,
    deriveOwnerTag(
      deriveOwnerTagKey('a-different-placeholder-secret-1234567890'),
      'u1',
      's1',
    ),
  );
});

test('the check maps missing, malformed, changed and ok', () => {
  assert.equal(checkOwnerTag([], tag), 'missing');
  assert.equal(checkOwnerTag(['nope'], tag), 'malformed');
  assert.equal(checkOwnerTag([tag, tag], tag), 'malformed');
  assert.equal(checkOwnerTag([`${tag}, ${tag}`], tag), 'malformed');
  assert.equal(checkOwnerTag([tag.toUpperCase()], tag), 'malformed');
  assert.equal(
    checkOwnerTag([deriveOwnerTag(key, 'u1', 's2')], tag),
    'changed',
  );
  assert.equal(checkOwnerTag([tag], tag), 'ok');
});

test('the session projection carries the tag, is stable across renewal and never the session id', async () => {
  const auth = (sessionId: string, updatedAt: string) =>
    ({
      ownerTagKey: key,
      api: {
        getSession: async () => ({
          user: { id: 'u1', name: 'n', email: 'e' },
          session: { id: sessionId, updatedAt },
        }),
      },
    }) as unknown as Parameters<typeof resolveSession>[0];
  const headers = new Headers({ cookie: 'x=1' });
  const first = await resolveSession(auth('s1', 'day-1'), headers);
  const renewed = await resolveSession(auth('s1', 'day-2'), headers);
  const relogin = await resolveSession(auth('s2', 'day-3'), headers);
  assert.ok(
    first.status === 'authenticated' &&
      renewed.status === 'authenticated' &&
      relogin.status === 'authenticated',
  );
  assert.equal(first.user.ownerTag, tag);
  assert.equal(renewed.user.ownerTag, first.user.ownerTag);
  assert.notEqual(relogin.user.ownerTag, first.user.ownerTag);
  assert.ok(!JSON.stringify(first).includes('"s1"'));
});
