// One proposed batch of tool calls (AGT-9 to AGT-20, AGT-28, AGT-29, AGT-32): admitted whole or
// refused whole, then run serially through the tool port, the submission last, stopping at the
// first stopping outcome.
import {
  attemptsExceeded,
  heldBack,
  severalSubmissions,
  tooManyCalls,
} from './corrections.rules.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import type { ProposedCall, ToolOutcome, TurnPorts } from './ports.types.js';
import { batchRefusal, type BatchRefusal } from './step.rules.js';
import type { Planned, StepService } from './step.service.js';
import type { TurnState } from './turn.state.js';

export type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;
type Refused = Extract<ToolOutcome, { kind: 'recoverable' }>;
export type OverLimit = 'too-many-calls' | 'tool-limit';
type Ended = Readonly<{
  code: TurnCode;
  accepted?: Partial<Pick<TurnOutcome, 'submitted'>>;
}>;

/** The results to join the context with, or how the batch ended the turn. */
export type Ran = readonly Continuing[] | Ended;

/** The batch as it runs: each call's result stands at its place in the proposal (AGT-29). */
type Batch = Readonly<{
  turn: TurnState;
  calls: readonly ProposedCall[];
  first: number;
  results: Continuing[];
}>;

type Refusal = Readonly<{
  /** The ordinal of the first call. */
  first: number;
  code: OverLimit | 'submission-not-run' | 'several-submissions';
  detail: string;
}>;

/** The calls of the batch that did not succeed, each named in words. */
const failedCalls = ({ calls, results }: Batch): string[] =>
  calls.flatMap((call, i) => {
    const result = results[i];
    return result?.kind === 'recoverable'
      ? [`${call.toolName} (call ${String(i + 1)}: ${result.code})`]
      : [];
  });

export class ToolBatchService {
  constructor(
    private readonly ports: Pick<TurnPorts, 'invokeTool' | 'callRefused'>,
    private readonly steps: StepService,
  ) {}

  /** Why the batch is refused whole, or undefined when it is admitted (AGT-9 to AGT-13). */
  admit(turn: TurnState, calls: unknown, step: Planned): BatchRefusal {
    if (step.final && turn.submission === undefined) {
      return 'invalid-proposal';
    }
    const { limits, caps } = turn.admission;
    return batchRefusal(calls, {
      maxCallsPerStep: limits.maxCallsPerStep,
      maxIdBytes: caps.callIdBytes,
      maxInputBytes: limits.maxToolInputBytes,
      exposure: step.exposure,
      seenCallIds: turn.seenCallIds,
      attemptsLeft: turn.budget.attemptsLeft(step.final),
    });
  }

  /** AGT-12, AGT-82: no attempt is reserved; each call is told with the ordinal it would have had. */
  refuseOverLimit(
    turn: TurnState,
    calls: readonly ProposedCall[],
    code: OverLimit,
    final: boolean,
  ): readonly Continuing[] {
    const detail =
      code === 'too-many-calls'
        ? tooManyCalls(calls.length, turn.admission.limits.maxCallsPerStep)
        : attemptsExceeded(calls.length, turn.budget.attemptsLeft(final));
    const first = turn.budget.toolAttempts;
    return this.refuseEach(calls, { first, code, detail });
  }

  /** AGT-14, AGT-29: the other calls in proposal order, then the one submission if they all gave `ok`. */
  async runCalls(
    turn: TurnState,
    calls: readonly ProposedCall[],
  ): Promise<Ran> {
    const first = turn.budget.reserve(calls.length);
    const batch: Batch = { turn, calls, first, results: [] };
    const all = [...calls.entries()];
    const submissions = all.filter(([, c]) => c.toolName === turn.submission);
    const order = all.filter(([, c]) => c.toolName !== turn.submission);
    if (submissions.length === 1) {
      order.push(...submissions);
    } else {
      for (const [i] of submissions) {
        const detail = severalSubmissions(submissions.length);
        this.refuseSubmission(batch, i, 'several-submissions', detail);
      }
    }
    for (const [done, [i, call]] of order.entries()) {
      const failed =
        call.toolName === turn.submission ? failedCalls(batch) : [];
      if (failed.length > 0) {
        const detail = heldBack(failed);
        this.refuseSubmission(batch, i, 'submission-not-run', detail);
        continue;
      }
      const ended = await this.runCall(batch, i, call);
      if (ended !== undefined) {
        for (const [later] of order.slice(done + 1)) {
          turn.effects.skip(first + later, 1);
        }
        return ended;
      }
    }
    return batch.results;
  }

  /** Runs one call into its place; returns how the turn ends, if it does. */
  private async runCall(
    { turn, first, results }: Batch,
    i: number,
    call: ProposedCall,
  ): Promise<Ended | undefined> {
    const outcome =
      this.steps.findHalt(turn.admission.limits.deadlineAt) ??
      (await this.invoke(turn, call, first + i));
    if (typeof outcome === 'string') {
      turn.effects.skip(first + i, 1);
      return { code: outcome };
    }
    const stop = turn.effects.settle(outcome, call.toolName, first + i);
    if (stop !== undefined) {
      return { code: stop };
    }
    if (outcome.kind !== 'ok' && outcome.kind !== 'recoverable') {
      return { code: 'effect-failed' };
    }
    if (outcome.kind === 'ok' && call.toolName === turn.submission) {
      return { code: 'ok', accepted: { submitted: outcome.output } };
    }
    results[i] = outcome;
    return undefined;
  }

  /** One call through the port; a throw is an unknown effect (AGT-18). */
  private async invoke(
    turn: TurnState,
    call: ProposedCall,
    ordinal: number,
  ): Promise<ToolOutcome> {
    const effectKey = turn.effects.key(ordinal);
    try {
      return await this.ports.invokeTool({
        ordinal,
        effectKey,
        toolName: call.toolName,
        toolCallId: call.toolCallId,
        input: call.input,
      });
    } catch {
      return { kind: 'unknown', recoveryRef: `recover:${effectKey}` };
    }
  }

  /** AGT-29, AGT-80: a submission that does not run is listed, told and answered in words. */
  private refuseSubmission(
    { turn, calls, first, results }: Batch,
    i: number,
    code: 'submission-not-run' | 'several-submissions',
    detail: string,
  ): void {
    turn.effects.skip(first + i, 1);
    const refused = calls.slice(i, i + 1);
    for (const result of this.refuseEach(refused, {
      first: first + i,
      code,
      detail,
    })) {
      results[i] = result;
    }
  }

  /**
   * AGT-29, AGT-80, AGT-82: the results of calls that do not run, each told to the consumer
   * first. Its report never changes the turn.
   */
  private refuseEach(
    calls: readonly ProposedCall[],
    { first, code, detail }: Refusal,
  ): Refused[] {
    return calls.map((call, i) => {
      try {
        this.ports.callRefused?.({
          ordinal: first + i,
          toolName: call.toolName,
          code,
        });
      } catch {
        // A consumer's failure is its own.
      }
      return { kind: 'recoverable', code, detail };
    });
  }
}
