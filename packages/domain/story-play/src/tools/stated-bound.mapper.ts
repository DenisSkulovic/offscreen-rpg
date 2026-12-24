import type { LocalToolBinding } from '@offscreen/agents/composition';
import { CALL_INPUT_BYTES } from '../story/story-limits.types.js';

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
