import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireCapability } from './member.rules.js';
import { AuthorityDenied } from './participant.errors.js';

const row = (canAdmin: boolean, canRead: boolean, canPlay: boolean) => ({
  id: 'm',
  canAdmin,
  canRead,
  canPlay,
});

test('STY-24 STY-25 read and play each come from their own flag, and administration from neither', () => {
  assert.deepEqual(requireCapability(row(false, true, false), 'read'), {
    memberId: 'm',
    canAdmin: false,
    canRead: true,
    canPlay: false,
  });
  assert.deepEqual(requireCapability(row(true, false, true), 'play'), {
    memberId: 'm',
    canAdmin: true,
    canRead: false,
    canPlay: true,
  });
});

test('STY-25 STY-44 an absent member and a member without the capability are refused alike', () => {
  for (const [member, capability] of [
    [undefined, 'read'],
    [undefined, 'play'],
    [row(true, false, true), 'read'],
    [row(true, true, false), 'play'],
  ] as const) {
    assert.throws(() => requireCapability(member, capability), AuthorityDenied);
  }
});
