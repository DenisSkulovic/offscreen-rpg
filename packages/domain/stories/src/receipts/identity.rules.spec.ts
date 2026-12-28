import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { keySchema } from '../story/operation.schema.js';
import {
  MANAGED_COLLECTION_OPERATION_LABEL,
  STORY_ID_LABEL,
  canonicalJson,
  deriveId,
  deriveManagedCollectionOperationId,
  deriveStoryId,
  intentDigest,
  requestIntent,
  sameIntent,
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

test('STY-29 request digest is deterministic, order-insensitive for keys, and action-scoped', () => {
  const actor = { userId: 'u1' };
  const digest = (
    action: 'create-story' | 'save-configuration',
    who: { userId: string },
    input: unknown,
  ) => intentDigest(requestIntent(action, who, input));
  const d1 = digest('create-story', actor, { a: 1, b: [1, 2] });
  assert.equal(d1, digest('create-story', actor, { b: [1, 2], a: 1 }));
  assert.match(d1, /^[0-9a-f]{64}$/);
  assert.notEqual(d1, digest('save-configuration', actor, { a: 1, b: [1, 2] }));
  assert.notEqual(
    d1,
    digest('create-story', { userId: 'u2' }, { a: 1, b: [1, 2] }),
  );
  assert.notEqual(d1, digest('create-story', actor, { a: 1, b: [2, 1] }));
});

test('STY-29 STY-30 requests with equal complete intent have equal canonical intent regardless of key order, and a different intent differs', () => {
  const actor = { userId: 'u1' };
  const a = requestIntent('create-story', actor, {
    b: 1,
    a: [2, { y: 1, x: 2 }],
    c: undefined,
  });
  const b = requestIntent('create-story', actor, {
    a: [2, { x: 2, y: 1 }],
    b: 1,
  });
  assert.equal(a, b);
  assert.notEqual(a, requestIntent('create-story', actor, { a: 1, b: 1 }));
  assert.notEqual(
    a,
    requestIntent('save-configuration', actor, {
      b: 1,
      a: [2, { y: 1, x: 2 }],
    }),
  );
});

test('STY-30 intent is canonical JSON and its digest is the sha256 of it', () => {
  const actor = { userId: 'u1' };
  const i1 = requestIntent('create-story', actor, { b: 1, a: 'x\0' });
  assert.equal(i1, requestIntent('create-story', actor, { a: 'x\0', b: 1 }));
  assert.equal(
    intentDigest(i1),
    createHash('sha256').update(i1, 'utf8').digest('hex'),
  );
  assert.ok(i1.includes('\\u0000'));
  assert.notEqual(
    i1,
    requestIntent('save-configuration', actor, { b: 1, a: 'x\0' }),
  );
  assert.equal(canonicalJson([null, undefined, 'é']), '[null,null,"é"]');
});

test('STY-53 intent is version 2', () => {
  assert.equal(
    requestIntent('create-story', { userId: 'u1' }, { a: 1 }),
    '{"action":"create-story","actor":"u1","input":{"a":1},"v":2}',
  );
  assert.match(
    requestIntent('save-configuration', { userId: 'u1' }, {}),
    /"v":2}$/,
  );
});

test('STY-30 an operation is the same only when both its digest and its intent are', () => {
  const kept = { intent: 'i', digest: 'd' };
  assert.equal(sameIntent(kept, { intent: 'i', digest: 'd' }), true);
  assert.equal(sameIntent(kept, { intent: 'other', digest: 'd' }), false);
  assert.equal(sameIntent(kept, { intent: 'i', digest: 'other' }), false);
});

test('STY-53 a receipt stored before a storyteller prompt existed still matches the same request, and one that names a prompt conflicts', () => {
  // A create-story intent exactly as it was stored then.
  const stored =
    '{"action":"create-story","actor":"alice","input":{"direction":"Begin at dawn.","profile":"default","references":[],"title":"A story"},"v":2}';
  const kept = { intent: stored, digest: intentDigest(stored) };
  const input = {
    title: 'A story',
    profile: 'default',
    direction: 'Begin at dawn.',
    references: [],
    storytellerPrompt: undefined,
  };
  const request = (changed: object) => {
    const intent = requestIntent(
      'create-story',
      { userId: 'alice' },
      { ...input, ...changed },
    );
    return { intent, digest: intentDigest(intent) };
  };
  assert.equal(sameIntent(kept, request({})), true);
  assert.equal(
    sameIntent(kept, request({ storytellerPrompt: 'Like a pirate.' })),
    false,
  );
});
