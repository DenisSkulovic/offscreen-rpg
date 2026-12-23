import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveAlias } from '../../src/configuration/alias.rules.js';
import { requestIntent } from '../../src/receipts/identity.rules.js';
import { agrees } from '../../src/creating-a-story/creation.rules.js';
import { issuesOf } from '../../src/story/invalid-input.mapper.js';
import { z } from 'zod';

test('STY-21 Each reference has a server-chosen, path-safe alias, unique within its revision: a taken alias gets a numeric suffix inside the length limit', () => {
  assert.equal(deriveAlias('The Bell', new Set()), 'the-bell');
  assert.equal(deriveAlias('The Bell', new Set(['the-bell'])), 'the-bell-2');
  assert.equal(
    deriveAlias('The Bell', new Set(['the-bell', 'the-bell-2'])),
    'the-bell-3',
  );
  const long = 'a'.repeat(60);
  const base = deriveAlias(long, new Set());
  const next = deriveAlias(long, new Set([base]));
  assert.equal(next.length, 48);
  assert.ok(next.endsWith('-2'));
});

test('Idempotency: requests with equal complete intent have equal canonical intent regardless of key order, and a different intent differs', () => {
  const actor = { userId: 'u1' } as Parameters<typeof requestIntent>[1];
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

test('Idempotency: input issues are reported as path and message', () => {
  const parsed = z
    .object({ a: z.object({ b: z.string() }) })
    .safeParse({ a: { b: 1 } });
  assert.ok(!parsed.success);
  assert.match(issuesOf(parsed.error).join(), /^a\.b: /);
});

// A create-story intent exactly as it was stored before a storyteller prompt existed.
const EARLIER_INTENT =
  '{"action":"create-story","actor":"alice","input":{"direction":"Begin at dawn.","profile":"default","references":[],"title":"A story"},"v":2}';

test('STY-9 STY-4 a receipt stored without a storyteller prompt still replays, and a request that names one conflicts', () => {
  const request = {
    title: 'A story',
    profile: 'default',
    direction: 'Begin at dawn.',
    references: [],
  };
  assert.equal(agrees(request, EARLIER_INTENT), true);
  const edited = { ...request, storytellerPrompt: 'Like a pirate.' };
  assert.equal(agrees(edited, EARLIER_INTENT), false);
});

test('STY-4 STY-9 a request agrees with its own intent and with none that differs in one field', () => {
  const request = {
    title: 'A story',
    profile: 'default',
    direction: 'Begin at dawn.',
    references: ['a', 'b'],
    storytellerPrompt: 'Like a pirate.',
  };
  const intent = requestIntent('create-story', { userId: 'u1' }, request);
  assert.equal(agrees(request, intent), true);
  for (const change of [
    { title: 'Other' },
    { profile: { profileId: 'p', revisionId: 'r' } },
    { direction: 'Elsewhere.' },
    { references: ['b', 'a'] },
    { storytellerPrompt: 'Like a parrot.' },
    { storytellerPrompt: undefined },
  ]) {
    assert.equal(
      agrees({ ...request, ...change }, intent),
      false,
      JSON.stringify(change),
    );
  }
});
