// Specification: the values of a scene and of an option's style (SP-385, SP-386).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { sceneSchema, storedOptionSchema } from './look.schema.js';

const scene = {
  base: '#18232c',
  second: '#49535c',
  light: '#c79b62',
  direction: 'around',
  spread: 'soft',
  haze: 'dense',
  texture: 'organic',
};

it('SP-385 a scene has all seven values and nothing else', () => {
  assert.ok(sceneSchema.safeParse(scene).success);
  assert.ok(!sceneSchema.safeParse({ ...scene, header: 'none' }).success);
  const { texture: _texture, ...six } = scene;
  assert.ok(!sceneSchema.safeParse(six).success);
});

it('SP-386 a value that a style lacks is the first of its list', () => {
  assert.deepEqual(
    storedOptionSchema.parse({ label: 'Go', style: { glow: true } }).style,
    { tone: 'plain', glow: true, symbol: 'none' },
  );
});
