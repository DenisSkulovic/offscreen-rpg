import { lockStoryRoot } from '@offscreen/stories';
import type { StartInput } from '../schemas/shapes.js';
import { repeatedStartRefusal } from './start-decision.js';
import { mayPlay, openingStep, storySetting } from './story.js';
import { refuse, type Actor, type Result, type Tx } from './shared.js';

export interface Started {
  readonly storyId: string;
  readonly stepId: string | null;
  readonly replayed: boolean;
}

/** The result of a repeated start: the stored story and step, or a conflict (SP-16, SP-99). */
export async function replayOf(
  tx: Tx,
  input: StartInput,
  actor: Actor,
  storyId: string,
): Promise<Result<Started>> {
  await lockStoryRoot(tx, storyId);
  if (!(await mayPlay(tx, actor, storyId))) {
    return refuse('not_found');
  }
  const refusal = repeatedStartRefusal(input, await storySetting(tx, storyId));
  if (refusal !== undefined) {
    return refusal;
  }
  const step = await openingStep(tx, storyId);
  return { storyId, stepId: step?.id ?? null, replayed: true };
}
