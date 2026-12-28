// Specification: what a passage's illustration offers or shows, as the browser parses it (SP-213).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { illustrationSchema } from './illustration.schema.js';

it('SP-213 none or failed carries the maximum, a shown one its size, a pending one nothing more', () => {
  for (const offer of [
    { state: 'none', maximum: '0' },
    { state: 'failed', maximum: '40000' },
    { state: 'pending' },
    { state: 'shown', width: 8, height: 6 },
  ]) {
    assert.deepEqual(illustrationSchema.parse(offer), offer);
  }
  for (const other of [
    { state: 'none' },
    { state: 'none', maximum: 40_000 },
    { state: 'none', maximum: '040' },
    { state: 'none', maximum: '1234567890123456789' },
    { state: 'pending', maximum: '1' },
    { state: 'shown', width: 0, height: 6 },
  ]) {
    assert.equal(illustrationSchema.safeParse(other).success, false);
  }
});
