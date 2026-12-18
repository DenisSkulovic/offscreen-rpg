import { choose, type Chosen } from './commands/choose.js';
import { readStart, type StartState } from './commands/read-start.js';
import { retry, type Retried } from './commands/retry.js';
import type { Actor, Result, StoryPlayConfig } from './commands/shared.js';
import { start, type Started } from './commands/start.js';

export type { StoryPlayConfig } from './commands/shared.js';

/** The commands of the renewed Story Play; the reads and progress join it with their issues. */
export interface StoryPlay {
  start(actor: Actor, input: unknown): Promise<Result<Started>>;
  readStart(actor: Actor, clientKey: string): Promise<StartState>;
  choose(actor: Actor, input: unknown): Promise<Result<Chosen>>;
  retry(actor: Actor, input: unknown): Promise<Result<Retried>>;
}

/** Only the user id of an actor is used; anything else on the object is not Story Play's. */
const who = (actor: Actor): Actor => ({ userId: actor.userId });

export function createStoryPlay(config: StoryPlayConfig): StoryPlay {
  return {
    start: (actor, input) => start(config, who(actor), input),
    readStart: (actor, clientKey) => readStart(config, who(actor), clientKey),
    choose: (actor, input) => choose(config, who(actor), input),
    retry: (actor, input) => retry(config, who(actor), input),
  };
}
