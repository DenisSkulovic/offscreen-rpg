// The offers of a published passage, saved as its publication saves them: what a picture is asked for by.
import type { Harness } from './harness.js';

/** Two offers of a passage, the first a square before the text. */
export async function offerPictures(
  h: Pick<Harness, 'exec'>,
  storyId: string,
  passage = 1,
): Promise<void> {
  await h.exec(
    `insert into story_illustration_offer (story_id, passage_number, number, place, shape, title, description, prompt)
     values ($1, $2, 1, 0, 'square', 'Gates', 'Stone gates.', 'Draw the gates.'),
            ($1, $2, 2, 1, 'landscape', 'Road', 'A road.', 'Draw the road.')`,
    [storyId, passage],
  );
}
