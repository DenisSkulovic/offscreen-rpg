import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { issuesOf } from './invalid-input.mapper.js';

test('Idempotency: input issues are reported as path and message', () => {
  const parsed = z
    .object({ a: z.object({ b: z.string() }) })
    .safeParse({ a: { b: 1 } });
  assert.ok(!parsed.success);
  assert.match(issuesOf(parsed.error).join(), /^a\.b: /);
});

test('STY-18 STY-26 every issue of a refused input is listed, in order', () => {
  const parsed = z
    .object({ a: z.string(), b: z.string() })
    .safeParse({ a: 1, b: 2 });
  assert.ok(!parsed.success);
  const issues = issuesOf(parsed.error);
  assert.equal(issues.length, 2);
  assert.match(issues[1] ?? '', /^b: /);
});
