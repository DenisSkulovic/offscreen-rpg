import type { LocalToolBinding } from './invocation.types.js';

/**
 * The tool states its input limit in its description and in the refusal of a call over it
 * (AGT-160, AGT-161). `counted` says what counts towards the limit.
 */
export function withStatedBound(
  binding: LocalToolBinding,
  maxInputBytes: number,
  counted?: string,
): LocalToolBinding {
  const closing = counted === undefined ? '' : `, ${counted}`;
  const bound = `One call takes at most ${String(maxInputBytes)} bytes of input${closing}.`;
  const { definition } = binding;
  const stated =
    typeof definition.description === 'string' ? definition.description : '';
  return {
    ...binding,
    definition: Object.assign({}, definition, {
      description: `${stated}\n\n${bound}`,
    }),
    invoke: async (input, context) => {
      const result = await binding.invoke(input, context);
      const { outcome } = result;
      return outcome.kind === 'recoverable' &&
        outcome.code === 'input-too-large'
        ? { ...result, outcome: { ...outcome, detail: bound } }
        : result;
    },
  };
}
