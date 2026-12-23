import {
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { CALL_INPUT_BYTES } from '../story/story-limits.types.js';

/** SP-57: what to do about each refusal of a read of the Library or the passages. */
const WHAT_TO_DO: ReadonlyMap<string, string> = new Map([
  [
    'not-found',
    'There is nothing there; take a path, version or passage number that a listing or search gives.',
  ],
  [
    'unknown-library',
    'No such Library; leave library out for your own, or name a reference listed under References.',
  ],
  [
    'invalid-query',
    'Search for at least one ordinary word, and fewer of them if the query is long.',
  ],
  ['invalid-cursor', 'Start again without a cursor.'],
]);

export const refuse = (code: string): never => {
  throw new LocalToolRefusal('recoverable', code, WHAT_TO_DO.get(code));
};

const BOUND = `One call takes at most ${String(CALL_INPUT_BYTES)} bytes of input, path and text included.`;

/** SP-230: the tool states the input bound in its description and in the refusal of a call over it. */
export function withStatedBound(binding: LocalToolBinding): LocalToolBinding {
  const { definition } = binding;
  const stated =
    typeof definition.description === 'string' ? definition.description : '';
  return {
    ...binding,
    definition: Object.assign({}, definition, {
      description: `${stated}\n\n${BOUND}`,
    }),
    invoke: async (input, context) => {
      const result = await binding.invoke(input, context);
      const { outcome } = result;
      return outcome.kind === 'recoverable' &&
        outcome.code === 'input-too-large'
        ? { ...result, outcome: { ...outcome, detail: BOUND } }
        : result;
    },
  };
}
