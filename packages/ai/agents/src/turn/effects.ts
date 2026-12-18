// What the turn knows of its tool effects (AGT-16 to AGT-20, AGT-44): effect keys, the calls never
// invoked, the applied and unresolved effects, and the tool-result byte limits.
import type { JSONValue } from 'ai';
import type { ToolDescriptor } from '../composition/definition.js';
import type { TurnLimits } from './limits.js';
import type { TurnCode, TurnOutcome } from './outcome.js';
import type { ToolOutcome } from './ports.js';
import { jsonBytes } from './step-rules.js';

const STOPPING: Readonly<Record<string, TurnCode>> = {
  denied: 'effect-denied',
  failed: 'effect-failed',
  cancelled: 'cancelled',
};

export class Effects {
  private readonly applied: string[] = [];
  private readonly unresolved: string[] = [];
  private readonly notInvoked: string[] = [];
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
      this.notInvoked.push(this.key(ordinal));
    }
  }

  /** Records one outcome's effect; returns the stopping code, if any. */
  settle(
    outcome: ToolOutcome,
    toolName: string,
    ordinal: number,
  ): TurnCode | undefined {
    const { kind } = outcome;
    if (kind === 'ok') {
      return this.settleOk(outcome.output, toolName, this.key(ordinal));
    }
    if (kind === 'recoverable') {
      return undefined;
    }
    const code = kind === 'unknown' ? undefined : STOPPING[kind];
    if (code === undefined) {
      this.unresolved.push(
        kind === 'unknown'
          ? outcome.recoveryRef
          : `recover:${this.key(ordinal)}`,
      );
      return 'unknown-effect';
    }
    if ((outcome as { effect?: string }).effect === 'applied') {
      this.applied.push(this.key(ordinal));
    }
    return code;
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
      notInvoked: this.notInvoked,
      effects: { applied: this.applied, unresolved: this.unresolved },
    };
  }
}
