// Specification: what a tool that reads in pages accepts as its offset (AGT-163).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { offsetArgument } from './paged-text.schema.js';

it('AGT-163 takes a whole offset from the start on, or none', () => {
  for (const offset of [undefined, 0, 500]) {
    assert.ok(offsetArgument.safeParse(offset).success);
  }
  for (const offset of [-1, 1.5, '3']) {
    assert.ok(!offsetArgument.safeParse(offset).success);
  }
});
