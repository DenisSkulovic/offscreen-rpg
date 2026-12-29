// A story begun before the setup: its start admitted an opening step that writes the documents and
// passage 1 together, and such a story goes on as it was (SP-358). No command makes one any more, so
// the step that a start admits is made into that opening.
import type { Actor, StartInput, StoryPlay } from './target.js';
import { isRefusal } from './target.js';

export async function startWithOpening(
  {
    play,
    exec,
  }: {
    readonly play: { readonly start: StoryPlay['start'] };
    readonly exec: (text: string, params?: readonly unknown[]) => Promise<void>;
  },
  actor: Actor,
  input: StartInput,
) {
  const started = await play.start(actor, input);
  if (!isRefusal(started)) {
    await exec(
      `update story_step set kind = 'opening', setup_number = null
       where story_id = $1 and setup_number = 1`,
      [started.storyId],
    );
  }
  return started;
}
