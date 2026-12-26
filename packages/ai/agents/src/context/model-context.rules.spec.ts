// Specification of the context caps and the initial context (AGT-21, AGT-25, AGT-74).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { jsonBytes } from '../canonical-json.mapper.js';
import type { ModelContextInput } from './context.types.js';
import {
  CONTEXT_CAPS,
  assembleModelContext,
  resolveCaps,
  utf8Bytes,
  wellFormed,
} from './model-context.rules.js';

const initial = (
  over: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof assembleModelContext> =>
  assembleModelContext(
    Object.assign<ModelContextInput, object>(
      { instructions: 'Follow the rules.', userInput: 'Where is it?' },
      over,
    ),
  );
const code = (result: ReturnType<typeof assembleModelContext>) =>
  result.ok ? 'ok' : result.code;

test('AGT-25 assembleModelContext returns the initial context or names the refusal', () => {
  assert.deepEqual(initial(), {
    ok: true,
    value: {
      instructions: 'Follow the rules.',
      messages: [{ role: 'user', content: 'Where is it?' }],
    },
  });
  assert.equal(code(initial({ instructions: '' })), 'invalid-input');
  assert.equal(code(initial({ userInput: 7 })), 'invalid-input');
  assert.equal(code(initial({ userInput: '' })), 'invalid-input');
  assert.equal(code(initial({ instructions: 'bad\udc00' })), 'invalid-unicode');
  assert.equal(code(initial({ userInput: 'bad\ud800' })), 'invalid-unicode');
  assert.equal(code(initial({ caps: { nope: 1 } })), 'caps-invalid');
  assert.equal(code(initial({ caps: { stepBytes: -1 } })), 'caps-invalid');
});

test('AGT-25 AGT-74 AGT-157 caps apply at their exact byte boundary, count UTF-8 and can only be lowered', () => {
  const cap = 96 * 1024;
  const prefix = '世'.repeat(Math.floor(cap / 3) - 1);
  const room = cap - utf8Bytes(prefix);
  assert.equal(initial({ userInput: prefix + 'a'.repeat(room) }).ok, true);
  assert.equal(
    code(initial({ userInput: prefix + 'a'.repeat(room + 1) })),
    'text-too-large',
  );
  const half = 'é'.repeat(32 * 1024);
  assert.equal(initial({ instructions: half }).ok, true);
  assert.equal(code(initial({ instructions: `${half}a` })), 'text-too-large');
  assert.equal(
    code(
      initial({
        userInput: 'x'.repeat(cap + 1),
        caps: { inputBytes: cap * 2 },
      }),
    ),
    'text-too-large',
  );
  assert.equal(code(initial({ caps: { inputBytes: 5 } })), 'text-too-large');
});

test('AGT-74 the whole first step may be exactly the step cap and not a byte more', () => {
  const size =
    jsonBytes({
      instructions: 'Follow the rules.',
      messages: [{ role: 'user', content: 'Where is it?' }],
    }) ?? 0;
  assert.equal(initial({ caps: { stepBytes: size } }).ok, true);
  assert.equal(
    code(initial({ caps: { stepBytes: size - 1 } })),
    'text-too-large',
  );
});

test('AGT-25 the inputs are not mutated and the result does not alias them', () => {
  const input = Object.freeze({
    instructions: 'Follow the rules.',
    userInput: 'Where is it?',
    caps: Object.freeze({ stepBytes: 100_000 }),
  });
  const result = assembleModelContext(input);
  assert.ok(result.ok);
  result.value.messages.push({ role: 'user', content: 'more' });
  const again = assembleModelContext(input);
  assert.ok(again.ok);
  assert.equal(again.value.messages.length, 1);
});

test('AGT-74 AGT-157 the ceilings are the policy caps and an override only lowers one', () => {
  const policy = {
    instructionsBytes: 65_536,
    inputBytes: 98_304,
    stepBytes: 2_097_152,
    callIdBytes: 128,
    jsonDepth: 16,
    jsonNodes: 4096,
  };
  assert.deepEqual(CONTEXT_CAPS, policy);
  assert.ok(Object.isFrozen(CONTEXT_CAPS));
  assert.deepEqual(resolveCaps(undefined), policy);
  assert.deepEqual(resolveCaps({ jsonDepth: 0, jsonNodes: 9999 }), {
    ...policy,
    jsonDepth: 0,
  });
  for (const bad of [null, 7, { jsonDepth: 1.5 }, { jsonDepth: '1' }]) {
    assert.equal(resolveCaps(bad), undefined, JSON.stringify(bad));
  }
  assert.equal(resolveCaps({ toString: 1 }), undefined);
});

test('AGT-83 AGT-103 text with a lone surrogate is not well formed', () => {
  assert.equal(wellFormed('a😀'), true);
  assert.equal(wellFormed('a\ud800'), false);
  assert.equal(wellFormed(1), false);
});
