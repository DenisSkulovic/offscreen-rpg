// The process-local tools of one composed agent: what a step offers and what a call runs. Never
// serialized and never placed in a Workflow.
import type { Tool } from 'ai';
import type {
  InvocationContext,
  InvocationResult,
  LocalToolBinding,
} from '../tools/invocation.types.js';

export class AgentBindingsService {
  /** Admitted (narrowed) tool names in definition order. */
  readonly names: readonly string[];

  // A Map, not an object, so an inherited name such as `constructor` is never a tool.
  constructor(private readonly bound: ReadonlyMap<string, LocalToolBinding>) {
    this.names = [...bound.keys()];
    Object.freeze(this);
  }

  /** Native schema-only definitions for exactly the given step exposure; throws on an unknown name. */
  toolsFor(exposure: readonly string[]): Record<string, Tool> {
    return Object.fromEntries(
      exposure.map((name) => {
        const binding = this.bound.get(name);
        if (binding === undefined) {
          throw new Error(`tool is not admitted: ${name}`);
        }
        return [name, binding.definition];
      }),
    );
  }

  async invoke(
    name: string,
    input: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const binding = this.bound.get(name);
    return binding === undefined
      ? {
          outcome: { kind: 'recoverable', code: 'unknown-tool' },
          disposition: { kind: 'known-no-effect' },
        }
      : binding.invoke(input, context);
  }
}
