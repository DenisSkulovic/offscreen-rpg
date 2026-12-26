import assert from 'node:assert/strict';
import { test } from 'vitest';
import { id } from '../../test/fixtures/scripted.js';
import {
  capabilitiesSchema,
  memberTargetSchema,
  participantSchema,
} from './participant.schema.js';

const target = { storyId: id(1), userId: 'u' };
const grants = { ...target, canAdmin: false, canRead: true, canPlay: true };

test('STY-25 a capability check asks for read or play and nothing else', () => {
  const ok = (capability: unknown) =>
    participantSchema.safeParse({ ...target, capability }).success;
  assert.equal(ok('read'), true);
  assert.equal(ok('play'), true);
  for (const capability of ['admin', 'Read', '', undefined]) {
    assert.equal(ok(capability), false, String(capability));
  }
});

test('STY-26 STY-68 a member change names a story UUID and a user id of 1 to 256 characters, and nothing else', () => {
  const ok = (value: unknown) => memberTargetSchema.safeParse(value).success;
  assert.equal(ok({ ...target, userId: 'u'.repeat(256) }), true);
  for (const value of [
    { ...target, userId: 'u'.repeat(257) },
    { ...target, userId: '' },
    { ...target, storyId: 'nope' },
    { ...target, extra: 1 },
  ]) {
    assert.equal(ok(value), false, JSON.stringify(value).slice(0, 80));
  }
});

test('STY-24 STY-26 a capability change states all three capabilities as booleans', () => {
  const ok = (value: unknown) => capabilitiesSchema.safeParse(value).success;
  assert.equal(ok(grants), true);
  for (const change of [
    { canAdmin: undefined },
    { canRead: undefined },
    { canPlay: 'yes' },
    { canSpend: true },
  ]) {
    assert.equal(ok({ ...grants, ...change }), false, JSON.stringify(change));
  }
});
