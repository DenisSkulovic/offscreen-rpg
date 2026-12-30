import { z } from 'zod';
import { sceneValues, type Scene } from './look.schema.js';

/** The number of the form in which a passage's row holds its scene. */
const FORMAT = 1;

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
