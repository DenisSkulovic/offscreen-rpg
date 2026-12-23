// Specification: what a passage or step row holds in its jsonb columns is checked where it is read
// (SP-84, SP-95).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  captureSchema,
  optionsSchema,
  pathsSchema,
  pinnedCaptureSchema,
} from './stored.schema.js';

it('SP-95 stored options and paths are read as written, and a malformed one is an error', () => {
  const options = [{ label: 'Wait', risk: 'cold' }];
  assert.deepEqual(optionsSchema.parse(options), options);
  assert.ok(!optionsSchema.safeParse([{ label: 'Go', run: 'x' }]).success);
  assert.deepEqual(pathsSchema.parse(['a.md']), ['a.md']);
  assert.ok(!pathsSchema.safeParse([1]).success);
});

it('SP-84 a capture keeps what it holds beyond the profile pin, and one without its pin is an error', () => {
  const profile = { profileId: 'p', revision: 2, revisionId: 'r' };
  // Stored before a story could have its own prompt: no flag.
  const capture = { profile, other: [1] };
  assert.deepEqual(captureSchema.parse(capture), capture);
  assert.deepEqual(pinnedCaptureSchema.parse(capture), capture);
  assert.ok(!captureSchema.safeParse({ profile: { profileId: 'p' } }).success);
  assert.ok(
    !pinnedCaptureSchema.safeParse({ profile: { profileId: 'p' } }).success,
  );
});
