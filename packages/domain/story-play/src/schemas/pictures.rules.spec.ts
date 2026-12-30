// Specification: a submission takes pictures, and what the model is told of it does not change.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { takingPictures } from './pictures.rules.js';

it('SP-417 anything is taken as pictures, the form the model is told stays, and another field is still refused', () => {
  const told = z.strictObject({ title: z.string() });
  const taking = takingPictures(told);

  for (const pictures of [undefined, null, 7, [{ prompt: 'A gate.' }]]) {
    assert.ok(taking.safeParse({ title: 'Night', pictures }).success);
  }
  assert.ok(!taking.safeParse({ title: 'Night', sketches: [] }).success);
  assert.deepEqual(z.toJSONSchema(taking), z.toJSONSchema(told));
});
