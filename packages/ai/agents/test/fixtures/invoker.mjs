import { composeAgent } from '../../dist/composition/index.js';

/** The composed bindings of `bindings` as the agent sees them: native definitions plus `invoke`. */
export function invokerOf(bindings) {
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: '1.0.0' })),
    terminal: 'text',
    limits: { maxSteps: 1, maxToolCalls: 1 },
  });
  if (!composed.ok) {
    throw new Error(`${composed.code}: ${composed.detail}`);
  }
  const { bindings: composedBindings } = composed;
  return {
    definitions: composedBindings.toolsFor(composedBindings.names),
    invoke: composedBindings.invoke.bind(composedBindings),
  };
}
