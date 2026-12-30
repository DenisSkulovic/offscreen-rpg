import { z } from 'zod';
import { sceneValues, type Scene } from './look.schema.js';

/** The number of the form in which a passage's row holds its scene. */
const FORMAT = 1;

const longest = <Word extends string>(words: readonly Word[]): Word =>
  words.reduce((a, b) => (b.length > a.length ? b : a));

/** The scene that takes the most bytes to name (SP-397). */
export const LONGEST_SCENE: Scene = {
  base: '#000000',
  second: '#000000',
  light: '#000000',
  direction: longest(sceneValues.direction.options),
  spread: longest(sceneValues.spread.options),
  haze: longest(sceneValues.haze.options),
  texture: longest(sceneValues.texture.options),
};

const storedSceneSchema = z.object({
  format: z.literal(FORMAT),
  ...sceneValues,
});

/** The scene that a row holds; none, which is neutral, for what this version does not know (SP-391). */
export function readScene(stored: unknown): Scene | undefined {
  const parsed = storedSceneSchema.safeParse(stored).data;
  if (parsed === undefined) {
    return undefined;
  }
  const { format: _format, ...scene } = parsed;
  return scene;
}

export function toStoredScene(scene: Scene) {
  return { format: FORMAT, ...scene };
}
