// What the turn knows of its tool effects (AGT-16 to AGT-20, AGT-44): effect keys, the calls never
// invoked, the applied and unresolved effects, and the tool-result byte limits.
import type { JSONValue } from 'ai';
import type { ToolDescriptor } from '../definition/definition.types.js';
import type { TurnLimits } from './admission.types.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import type { ToolOutcome } from '../ports/ports.types.js';
import { jsonBytes } from '../canonical-json.mapper.js';

const STOPPING = {
  denied: 'effect-denied',
  failed: 'effect-failed',
  cancelled: 'cancelled',
} as const satisfies Record<'denied' | 'failed' | 'cancelled', TurnCode>;

export class EffectsState {
  private readonly applied: string[] = [];
  private readonly unresolved: string[] = [];
  private readonly notInvoked: number[] = [];
  private resultBytes = 0;

  constructor(
    private readonly turnId: string,
    private readonly limits: TurnLimits,
    private readonly tools: readonly ToolDescriptor[],
  ) {}

  key(ordinal: number): string {
    return `${this.turnId}:e${String(ordinal)}`;
  }

  /** Records `count` calls from `first` as never invoked. */
  skip(first: number, count: number): void {
    for (let ordinal = first; ordinal < first + count; ordinal += 1) {
      this.notInvoked.push(ordinal);
    }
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

  record(): Pick<TurnOutcome, 'notInvoked' | 'effects'> {
    return {
      notInvoked: this.notInvoked
        .toSorted((a, b) => a - b)
        .map((ordinal) => this.key(ordinal)),
      effects: { applied: this.applied, unresolved: this.unresolved },
    };
  }
}
