// What the turn knows of its tool effects (AGT-16 to AGT-20, AGT-44): effect keys, the proposed
// calls never invoked, the applied and unresolved effects, and the tool-result byte limits.
import type { JSONValue } from 'ai';
import type { ToolDescriptor } from '../definition/definition.types.js';
import type { TurnLimits } from './admission.types.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import type { ProposedCall, ToolOutcome } from '../ports/ports.types.js';
import { jsonBytes } from '../canonical-json.mapper.js';

const STOPPING = {
  denied: 'effect-denied',
  failed: 'effect-failed',
  cancelled: 'cancelled',
} as const satisfies Record<'denied' | 'failed' | 'cancelled', TurnCode>;

export class EffectsState {
  private readonly applied: string[] = [];
  private readonly unresolved: string[] = [];
  private readonly proposed: { key: string; call: unknown }[] = [];
  private readonly reached = new Set<unknown>();
  private resultBytes = 0;

  constructor(
    private readonly turnId: string,
    private readonly limits: TurnLimits,
    private readonly tools: readonly ToolDescriptor[],
  ) {}

  key(ordinal: number): string {
    return `${this.turnId}:e${String(ordinal)}`;
  }

  /** The calls a step proposed, as observed: nothing about them is checked yet. */
  propose(stepId: string, calls: unknown): void {
    const list: readonly unknown[] = Array.isArray(calls) ? calls : [];
    for (const [place, call] of list.entries()) {
      this.proposed.push({ key: `${stepId}:c${String(place)}`, call });
    }
  }

  /** A proposed call that goes to the tool port. */
  reach(call: ProposedCall): void {
    this.reached.add(call);
  }

  /** Records one outcome's effect; returns the stopping code, if any. */
  settle(
    outcome: ToolOutcome,
    toolName: string,
    ordinal: number,
  ): TurnCode | undefined {
    if (outcome.kind === 'ok') {
      return this.settleOk(outcome.output, toolName, this.key(ordinal));
    }
    if (outcome.kind === 'recoverable') {
      return undefined;
    }
    if (outcome.kind === 'unknown') {
      this.unresolved.push(outcome.recoveryRef);
      return 'unknown-effect';
    }
    if (outcome.effect === 'applied') {
      this.applied.push(this.key(ordinal));
    }
    return STOPPING[outcome.kind];
  }

  private settleOk(
    output: JSONValue,
    toolName: string,
    effectKey: string,
  ): TurnCode | undefined {
    if (this.tools.find((tool) => tool.name === toolName)?.kind === 'write') {
      this.applied.push(effectKey);
    }
    const bytes = jsonBytes(output);
    this.resultBytes += bytes ?? 0;
    const over =
      bytes === undefined ||
      bytes > this.limits.maxToolResultBytes ||
      this.resultBytes > this.limits.maxCumulativeToolResultBytes;
    return over ? 'effect-failed' : undefined;
  }

  /** A malformed call is listed too, with what it has. */
  private describeUnrun(
    key: string,
    call: unknown,
  ): TurnOutcome['notInvoked'][number] {
    const { toolName, input } = (call ?? {}) as Partial<ProposedCall>;
    return {
      key,
      toolName: typeof toolName === 'string' ? toolName : '',
      input,
    };
  }

  record(): Pick<TurnOutcome, 'notInvoked' | 'effects'> {
    return {
      notInvoked: this.proposed
        .filter(({ call }) => !this.reached.has(call))
        .map(({ key, call }) => this.describeUnrun(key, call)),
      effects: { applied: this.applied, unresolved: this.unresolved },
    };
  }
}
