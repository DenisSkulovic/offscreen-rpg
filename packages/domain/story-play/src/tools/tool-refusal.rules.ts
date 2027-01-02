import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { ToolRefusal } from '../schemas/shapes.schema.js';

/** SP-285: what to do about each refusal of a read of the passages. */
const WHAT_TO_DO: ReadonlyMap<ToolRefusal, string> = new Map([
  [
    'not-found',
    'There is nothing there; take a path or passage number that a listing or search gives.',
  ],
  [
    'invalid_query',
    'Give one to 32 words, letters or digits, that stand in the passage.',
  ],
]);

export const refuse = (code: ToolRefusal): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO.get(code));
};
