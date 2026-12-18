import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveAlias } from '../../src/configuration/alias.js';
import { initialSettings } from '../../src/configuration/creative-settings.js';
import { creativeSettingsInputSchema } from '../../src/schemas.js';
import { requestIntent } from '../../src/stories/identity.js';
import { issuesOf } from '../../src/stories/schemas.js';
import { z } from 'zod';

test('Each reference has a server-chosen, path-safe alias, unique within its revision: a taken alias gets a numeric suffix inside the length limit', () => {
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

test('Creative settings: without a prepared release the client states the ceiling, which is stored with no locks', () => {
  const level = {
    characters: 'reference-only',
    places: 'reference-only',
    groups: 'reference-only',
    worldElements: 'reference-only',
    history: 'reference-only',
  };
  const given = creativeSettingsInputSchema.parse({
    inventionCeiling: level,
    overrides: {},
    inventionPreset: 'canon-bound',
    invention: level,
  });
  const result = initialSettings(given, undefined);
  assert.deepEqual(
    result.kind === 'ok' ? result.settings.locks : result.kind,
    [],
  );
});
