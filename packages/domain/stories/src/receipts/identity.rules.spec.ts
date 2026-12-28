import assert from 'node:assert/strict';
import { test } from 'vitest';
import { keySchema } from '../story/operation.schema.js';
import {
  MANAGED_COLLECTION_OPERATION_LABEL,
  STORY_ID_LABEL,
  canonicalJson,
  deriveId,
  deriveManagedCollectionOperationId,
  deriveStoryId,
} from './identity.rules.js';

test('STY-17 derived ids are deterministic, valid UUIDs, and domain-separated', () => {
  const actor = { userId: 'u1' };
  const story = deriveStoryId(actor, 'k');
  const op = deriveManagedCollectionOperationId(actor, 'k');
  assert.equal(story, deriveStoryId(actor, 'k'));
  assert.notEqual(story, op);
  assert.notEqual(story, deriveStoryId({ userId: 'u2' }, 'k'));
  assert.notEqual(story, deriveStoryId(actor, 'k2'));
  assert.match(
    story,
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(
    deriveId(STORY_ID_LABEL, actor, 'k'),
    deriveId(MANAGED_COLLECTION_OPERATION_LABEL, actor, 'k'),
  );
  // Length prefixing: ("ab","c") differs from ("a","bc").
  assert.notEqual(
    deriveId('l', { userId: 'ab' }, 'c'),
    deriveId('l', { userId: 'a' }, 'bc'),
  );
  assert.equal(keySchema.safeParse(op).success, true);
});

// Computed outside this code. A retry after a release must still name the same story.
test('STY-17 the ids of one actor and key never change between releases', () => {
  const actor = { userId: 'zoë' };
  assert.equal(
    deriveStoryId(actor, 'k'),
    '6b310847-f277-5511-b9e7-a649fc41ba05',
  );
  assert.equal(
    deriveManagedCollectionOperationId(actor, 'k'),
    'b49eb2b8-4366-5519-bb9f-c5be78ac1165',
  );
});

test('STY-30 the canonical text of a request is JSON with sorted keys', () => {
  assert.equal(canonicalJson([null, undefined, 'é']), '[null,null,"é"]');
  assert.equal(
    canonicalJson({ b: 1, a: 'x\0', c: undefined }),
    '{"a":"x\\u0000","b":1}',
  );
});
