// Specification: what a passage's illustration offers or shows, as the browser parses it (SP-425).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { illustrationSchema } from './illustration.schema.js';

it('SP-425 none, failed and pending carry nothing more, a shown one its size', () => {
  for (const offer of [
    { state: 'none' },
    { state: 'failed' },
    { state: 'pending' },
    { state: 'shown', width: 8, height: 6 },
  ]) {
    assert.deepEqual(illustrationSchema.parse(offer), offer);
  }
  for (const other of [
    { state: 'none', maximum: '40000' },
    { state: 'failed', maximum: '40000' },
    { state: 'shown', width: 0, height: 6 },
  ]) {
    assert.equal(illustrationSchema.safeParse(other).success, false);
  }
});
