// Specification: what a reading tool says about paging and accepts as its offset (SP-229, SP-232).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { offsetArgument, PAGED } from './paged-text.schema.js';

it('SP-232 SP-229 tells the model the page size and takes a whole offset from the start on, or none', () => {
  assert.match(PAGED, /10000 characters/);
  for (const offset of [undefined, 0, 10_000]) {
    assert.ok(offsetArgument.safeParse(offset).success);
  }
  for (const offset of [-1, 1.5, '3']) {
    assert.ok(!offsetArgument.safeParse(offset).success);
  }
});
