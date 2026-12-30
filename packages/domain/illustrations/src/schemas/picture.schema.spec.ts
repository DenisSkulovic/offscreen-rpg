// Specification: an offered picture of a passage, as the browser parses it (IL-33, IL-34).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { pictureSchema } from './picture.schema.js';

const picture = {
  number: 1,
  place: 0,
  shape: 'portrait',
  title: 'Gates',
  description: 'Stone gates open.',
};
const attempt = '00000000-0000-4000-8000-000000000002';

it('IL-33 IL-34 an offered picture is read with its state, a pending one with how long ago it was asked for', () => {
  for (const read of [
    { ...picture, state: 'offered', canAsk: true },
    { number: 1, shape: 'landscape', state: 'failed', attempt, canAsk: false },
    { ...picture, state: 'pending', attempt, askedMsAgo: 0, canAsk: false },
    { ...picture, state: 'shown' },
  ]) {
    assert.deepEqual(pictureSchema.parse(read), read);
  }
  for (const other of [
    { ...picture, state: 'pending' },
    { ...picture, state: 'none' },
    { ...picture, state: 'offered', prompt: 'Draw the gates.' },
  ]) {
    assert.equal(pictureSchema.safeParse(other).success, false);
  }
});
