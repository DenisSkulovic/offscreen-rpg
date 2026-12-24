import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideSkillSetRefusal,
  isHeadContent,
  isSameContent,
  normalizeContent,
} from './content.rules.js';
import { requestDigest } from './profile-identity.rules.js';
import { profileContentSchema } from './profile.schema.js';
import type { RevisionRow } from './profile.types.js';

const base = { name: 'Dry wit', description: '', body: 'Narrate plainly.' };
const one = '00000000-0000-4000-8000-000000000001';
const two = '00000000-0000-4000-8000-000000000002';
const content = profileContentSchema.parse({
  ...base,
  skillVersionIds: [two, one],
});

test('STL-36 digest canonicalization ignores key order and skill order, binds scope', () => {
  const a = normalizeContent(content);
  const b = normalizeContent(
    profileContentSchema.parse({
      skillVersionIds: [one, two],
      body: base.body,
      description: base.description,
      name: base.name,
    }),
  );
  const scope = { profileId: 'p', expectedRevisionId: 'r' };
  assert.equal(
    requestDigest('save', { ...scope, content: a }),
    requestDigest('save', {
      content: b,
      expectedRevisionId: 'r',
      profileId: 'p',
    }),
  );
  assert.deepEqual(a.skillVersionIds, [one, two]);
  // The caller's own list is left as it was.
  assert.deepEqual(content.skillVersionIds, [two, one]);
});

test('STL-11 STL-34 content equals the head only when every part of it does', () => {
  const head: RevisionRow = {
    id: 'r',
    profileId: 'p',
    revision: 1,
    ...base,
    bodySha256: '',
    presentation: {},
    createdBy: 'alice',
    createdAt: '',
  };
  const sorted = normalizeContent(content);
  assert.ok(isHeadContent(head, [two, one], sorted));
  assert.ok(!isHeadContent(head, [one], sorted));
  for (const patch of [
    { name: 'Other' },
    { description: 'Other' },
    { body: 'Narrate plainly. ' },
    { presentation: { accent: 'red' } },
  ]) {
    assert.ok(
      !isSameContent(sorted, { ...sorted, ...patch }),
      JSON.stringify(patch),
    );
  }
});

test('STL-44 a skill set must be stored whole and have distinct names', () => {
  assert.equal(decideSkillSetRefusal([], []), undefined);
  assert.equal(decideSkillSetRefusal(['1', '2'], ['a', 'b']), undefined);
  assert.equal(decideSkillSetRefusal(['1', '2'], ['a']), 'unknown-skill');
  assert.equal(
    decideSkillSetRefusal(['1', '2'], ['a', 'a']),
    'ambiguous-skill',
  );
});
