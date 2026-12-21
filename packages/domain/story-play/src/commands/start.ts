import { startInputSchema } from '../schemas/shapes.js';
import { promptStart } from './start-prompt.js';
import type { Started } from './start-shared.js';
import {
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
} from './shared.js';

export type { Started } from './start-shared.js';

export async function start(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<Started>> {
  const parsed = startInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  return await promptStart(config, actor, parsed.data);
}
