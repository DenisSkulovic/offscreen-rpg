// What finishes a step (SP-363): its published passage or, for a setup, its published setup.
import type { Finished } from './story-play.types.js';

/** `setup` is the number of the step's row in `story_setup`, null while there is none. */
export function finishOf(
  { publishedPassage }: { readonly publishedPassage: number | null },
  setup: number | null,
): Finished | undefined {
  if (publishedPassage !== null) {
    return { passage: publishedPassage };
  }
  return setup === null ? undefined : { setup };
}
