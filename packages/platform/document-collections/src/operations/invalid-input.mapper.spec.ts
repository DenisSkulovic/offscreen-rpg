import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { toInvalidInput } from './invalid-input.mapper.js';

test('DC-83 each issue names its field and rule, and the input itself when it has no field', () => {
  const schema = z.strictObject({ a: z.strictObject({ b: z.string() }) });
  const nested = schema.safeParse({ a: { b: 7 } });
  const bare = schema.safeParse('secret text');
  assert.ok(!nested.success && !bare.success);
  const mapped = toInvalidInput(nested.error);
  assert.equal(mapped.kind, 'invalid-input');
  assert.equal(mapped.issues.length, 1);
  assert.match(mapped.issues[0] ?? '', /^a\.b: /);
  const whole = toInvalidInput(bare.error);
  assert.match(whole.issues[0] ?? '', /^\(input\): /);
  assert.doesNotMatch(JSON.stringify(whole), /secret/);
});
