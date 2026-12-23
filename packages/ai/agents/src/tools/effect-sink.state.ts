import type { ToolOutcome } from '../ports/ports.types.js';
import type {
  EffectFact,
  InvocationResult,
  ObserveEffect,
} from './invocation.types.js';

/** The private per-call sink: applied is never overwritten and uncertainty is never downgraded. */
export class EffectSinkState {
  private fact: EffectFact | undefined;

  constructor(
    private readonly isWrite: boolean,
    private readonly effectKey: string,
  ) {}

  readonly observe: ObserveEffect = (next) => {
    const current = this.fact?.kind;
    const downgrade =
      next.kind === 'known-no-effect' && current === 'unresolved';
    if (current !== 'known-applied' && !downgrade) {
      this.fact = next;
    }
  };

  /** The effect known from the owner's fact, or by nature for a read; undefined when unproven. */
  known(): 'none' | 'applied' | undefined {
    const kind = this.fact?.kind;
    if (kind === 'known-applied') {
      return 'applied';
    }
    const none =
      kind === 'known-no-effect' || (kind === undefined && !this.isWrite);
    return none ? 'none' : undefined;
  }

  result(outcome: ToolOutcome): InvocationResult {
    return { outcome, disposition: this.fact ?? { kind: 'none-observed' } };
  }

  unknown(): InvocationResult {
    const fact = this.fact;
    const recoveryRef =
      fact?.kind === 'unresolved' && fact.recoveryRef !== undefined
        ? fact.recoveryRef
        : this.effectKey;
    return this.result({ kind: 'unknown', recoveryRef });
  }
}
