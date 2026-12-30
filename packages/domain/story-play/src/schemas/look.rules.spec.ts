// Specification: the form in which a passage's row holds its scene (SP-391).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { readScene, toStoredScene } from './look.rules.js';

const scene = {
  base: '#000000',
  second: '#111111',
  light: '#222222',
  direction: 'left',
  spread: 'focused',
  haze: 'none',
  texture: 'smooth',
} as const;

it('SP-391 a stored scene reads as it was kept, and an unknown format as neutral', () => {
  const stored = toStoredScene(scene);
  assert.deepEqual(readScene(stored), scene);
  assert.equal(readScene({ ...stored, format: stored.format + 1 }), undefined);
  assert.equal(readScene(null), undefined);
});
