// The turn's budget (AGT-31, AGT-33, AGT-36 to AGT-38): steps, tool attempts and reported tokens,
// and whether the next step may be sent, as a final step or not, and what it is offered.
import type { TurnLimits } from './admission.types.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import type { StepUsage } from '../ports/ports.types.js';

/** The next step as planned: its number, whether it is final, and the tokens it is offered. */
export type Step = Readonly<{
  number: number;
  final: boolean;
  inputOffered: number;
  outputOffered: number;
}>;

export class BudgetState {
  private steps = 0;
  private attempts = 0;
  private inputTokens = 0;
  private outputTokens = 0;
  private latestInput = 0;
  private finalSteps = 0;
  private forceFinal = false;
  /** Tool attempts and final steps kept for the submission tool; 0 without a tool terminal. */
  private readonly reserved: number;

  constructor(
    private readonly limits: TurnLimits,
    private readonly toolTerminal: boolean,
  ) {
    this.reserved = toolTerminal ? (limits.submissionAttempts ?? 0) : 0;
  }

  get toolAttempts(): number {
    return this.attempts;
  }

  /** The next step, or why none may be sent. `now` is the turn's clock reading. */
  plan(now: number): Step | TurnCode {
    const limits = this.limits;
    if (this.steps >= limits.maxSteps) {
      return 'step-limit';
    }
    const inputOffered = limits.maxCumulativeInputTokens - this.inputTokens;
    const totalOutput = limits.maxCumulativeOutputTokens - this.outputTokens;
    const ordinaryOutput = totalOutput - limits.finalOutputTokens;
    const final = this.isFinal(now, inputOffered, ordinaryOutput);
    if (final && this.toolTerminal) {
      if (this.finalSteps >= this.reserved) {
        return 'step-limit';
      }
      this.finalSteps += 1;
    }
    const outputOffered = final ? totalOutput : ordinaryOutput;
    if (inputOffered <= 0 || outputOffered <= 0) {
      return 'generation-limit';
    }
    this.steps += 1;
    return { number: this.steps, final, inputOffered, outputOffered };
  }

  private isFinal(
    now: number,
    inputOffered: number,
    ordinaryOutput: number,
  ): boolean {
    const limits = this.limits;
    const step = this.steps + 1;
    const spent = this.toolTerminal
      ? step > limits.maxSteps - this.reserved ||
        this.attempts >= limits.maxToolAttempts - this.reserved
      : step >= limits.maxSteps || this.attempts >= limits.maxToolAttempts;
    return (
      this.forceFinal ||
      spent ||
      limits.deadlineAt - now <= limits.finalTimeReserveMs ||
      ordinaryOutput <= 0 ||
      inputOffered < 2 * this.latestInput
    );
  }

  /** Makes the next step final (AGT-27, AGT-28). */
  finishNext(): void {
    this.forceFinal = true;
  }

  /** AGT-36, AGT-37: an unreported count is everything the step was offered. */
  count(usage: StepUsage | undefined, step: Step): void {
    this.latestInput =
      this.readTokenCount(usage?.inputTokens) ?? step.inputOffered;
    this.inputTokens += this.latestInput;
    this.outputTokens +=
      this.readTokenCount(usage?.outputTokens) ?? step.outputOffered;
  }

  private readTokenCount(value: unknown): number | undefined {
    return typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0
      ? value
      : undefined;
  }

  /** How many more tool attempts a step may reserve (AGT-12). */
  attemptsLeft(final: boolean): number {
    const ceiling = final
      ? this.limits.maxToolAttempts
      : this.limits.maxToolAttempts - this.reserved;
    return ceiling - this.attempts;
  }

  /** Reserves `count` attempts and returns the ordinal of the first; never refunded. */
  reserve(count: number): number {
    const first = this.attempts;
    this.attempts += count;
    return first;
  }

  usage(): TurnOutcome['usage'] {
    return {
      steps: this.steps,
      toolAttempts: this.attempts,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
    };
  }
}
