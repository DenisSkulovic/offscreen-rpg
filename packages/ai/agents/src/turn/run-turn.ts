// The agent turn (AGT-5 to AGT-38, AGT-67, AGT-68): deterministic async code over injected ports,
// safe to run as Workflow code. It never retries and never calls a provider.
import type { ModelMessage } from 'ai';
import { serializedBytes } from '../context/model-context.js';
import {
  acceptResponse,
  toolResultMessage,
  type Rejection,
} from '../context/response.js';
import {
  admit,
  type Admission,
  type AdmittedTurn,
  type TurnDefinition,
} from './admission.js';
import { Budget, type Step } from './budget.js';
import { Effects } from './effects.js';
import type { TurnCode, TurnOutcome } from './outcome.js';
import type {
  ProposedCall,
  StepObservation,
  ToolOutcome,
  TurnPorts,
} from './ports.js';
import {
  answerMeaning,
  batchRefusal,
  finalInstructions,
  rejected,
  unsuccessful,
} from './step-rules.js';

type Answer = Extract<StepObservation, { kind: 'answer' }>;
type Proposals = Extract<StepObservation, { kind: 'proposals' }>;
type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;
type Accepted = Partial<Pick<TurnOutcome, 'answer' | 'object' | 'submitted'>>;
/** What the turn does next: stop with an outcome, or carry on. */
type Next = TurnOutcome | undefined;
type Planned = Step & Readonly<{ exposure: readonly string[] }>;

class Turn {
  private messages: readonly ModelMessage[];
  private readonly seenCallIds = new Set<string>();
  private readonly submission: string | undefined;
  private readonly budget: Budget;
  private readonly effects: Effects;
  private reminded = 0;

  constructor(
    private readonly admission: Admission,
    private readonly ports: TurnPorts,
  ) {
    const { terminal, tools } = admission.definition;
    this.messages = admission.messages;
    this.submission = typeof terminal === 'object' ? terminal.tool : undefined;
    this.budget = new Budget(admission.limits, this.submission !== undefined);
    this.effects = new Effects(admission.turnId, admission.limits, tools);
  }

  async run(): Promise<TurnOutcome> {
    for (;;) {
      const step = this.plan();
      if (typeof step === 'string') {
        return this.finish(step);
      }
      const observed = await this.generate(step);
      if (typeof observed === 'string') {
        return this.finish(observed);
      }
      const next =
        observed.kind === 'answer'
          ? this.answer(observed, step)
          : await this.batch(observed, step);
      if (next !== undefined) {
        return next;
      }
    }
  }

  private finish(code: TurnCode, accepted: Accepted = {}): TurnOutcome {
    return {
      code,
      ...(code === 'ok' ? accepted : {}),
      ...this.effects.record(),
      usage: this.budget.usage(),
    };
  }

  private halted(): TurnCode | undefined {
    if (this.ports.isCancelled()) {
      return 'cancelled';
    }
    return this.ports.now() >= this.admission.limits.deadlineAt
      ? 'deadline'
      : undefined;
  }

  /** The next step and the tools it exposes, or why the turn stops first (AGT-32, AGT-33). */
  private plan(): Planned | TurnCode {
    const step = this.halted() ?? this.budget.plan(this.ports.now());
    if (typeof step === 'string') {
      return step;
    }
    const exposure = step.final
      ? [this.submission].filter((name): name is string => name !== undefined)
      : this.admission.definition.tools.map((tool) => tool.name);
    return { ...step, exposure };
  }

  /** AGT-5 to AGT-7: one generation request, its failures, and its counted usage. */
  private async generate(
    step: Planned,
  ): Promise<Answer | Proposals | TurnCode> {
    const { instructions, limits, definition, turnId } = this.admission;
    let observed: StepObservation;
    try {
      observed = await this.ports.generateStep({
        stepId: `${turnId}:s${String(step.number)}`,
        instructions: step.final
          ? finalInstructions(instructions, this.submission)
          : instructions,
        messages: this.messages,
        exposure: step.exposure,
        finalOnly: step.final,
        terminal: definition.terminal,
        remaining: {
          deadlineAt: limits.deadlineAt,
          inputTokens: step.inputOffered,
          outputTokens: step.outputOffered,
        },
      });
    } catch {
      return 'generation-failed';
    }
    if (observed.kind !== 'answer' && observed.kind !== 'proposals') {
      return unsuccessful(observed);
    }
    this.budget.count(observed.usage, step);
    return this.halted() ?? observed;
  }

  /** Adds messages to the context, or names why they cannot join it (AGT-21, AGT-24). */
  private join(added: readonly ModelMessage[] | Rejection): Next {
    if (typeof added === 'string') {
      return this.finish(rejected(added));
    }
    this.messages = [...this.messages, ...added];
    const bytes = serializedBytes({
      instructions: this.admission.instructions,
      messages: this.messages,
    });
    return bytes > this.admission.caps.stepBytes
      ? this.finish('context-limit')
      : undefined;
  }

  /** AGT-26 to AGT-30. */
  private answer(observed: Answer, step: Planned): Next {
    const terminal = this.admission.definition.terminal;
    const meaning = answerMeaning(terminal, step.final, observed);
    if (meaning === 'continue') {
      return this.continueAfterText(observed);
    }
    if (meaning === 'text' && typeof observed.text === 'string') {
      return this.finish('ok', { answer: observed.text });
    }
    return meaning === 'object' && observed.object !== undefined
      ? this.finish('ok', { object: observed.object })
      : this.finish('invalid-answer');
  }

  /** AGT-28, AGT-75: a text answer is reminded while the limit allows, else the turn finishes. */
  private continueAfterText(observed: Answer): Next {
    const { caps, limits } = this.admission;
    const said = acceptResponse(observed.responseMessages, [], caps);
    if (typeof said === 'string') {
      return this.finish(rejected(said));
    }
    if (this.reminded >= (limits.textReminders ?? 0)) {
      this.budget.finishNext();
      return this.join(said);
    }
    this.reminded += 1;
    const reminder = `Every reply must call a tool. To finish, call ${String(this.submission)}.`;
    return this.join([...said, { role: 'user', content: reminder }]);
  }

  /** AGT-9 to AGT-13, AGT-22, AGT-29: admit the batch and its response whole, then run it. */
  private async batch(
    { calls, responseMessages }: Proposals,
    step: Planned,
  ): Promise<Next> {
    const caps = this.admission.caps;
    const refusal = this.admitBatch(calls, step);
    if (refusal !== undefined && refusal !== 'too-many-calls') {
      return this.finish(refusal);
    }
    const response = acceptResponse(responseMessages, calls, caps);
    if (typeof response === 'string') {
      return this.finish(rejected(response));
    }
    calls.forEach((call) => this.seenCallIds.add(call.toolCallId));
    const results =
      refusal === 'too-many-calls'
        ? this.refuseOversized(calls)
        : await this.reserveAndRun(calls);
    if (!Array.isArray(results)) {
      return results;
    }
    const toolMessage = toolResultMessage(calls, results, caps);
    return this.join(
      typeof toolMessage === 'string'
        ? toolMessage
        : [...response, toolMessage],
    );
  }

  private reserveAndRun(calls: readonly ProposedCall[]) {
    const first = this.budget.reserve(calls.length);
    return this.mixed(calls)
      ? this.refuseMixed(calls, first)
      : this.invokeAll(calls, first);
  }

  /** AGT-74: no call of the batch runs or is reserved; each result names the limit. */
  private refuseOversized(calls: readonly ProposedCall[]): Continuing[] {
    const detail = `one reply may propose at most ${String(this.admission.limits.maxCallsPerStep)} tool calls, and this one proposed ${String(calls.length)}; none ran`;
    return calls.map(() => ({
      kind: 'recoverable',
      code: 'too-many-calls',
      detail,
    }));
  }

  private admitBatch(calls: unknown, step: Planned) {
    if (step.final && this.submission === undefined) {
      return 'invalid-proposal';
    }
    const limits = this.admission.limits;
    return batchRefusal(calls, {
      maxCallsPerStep: limits.maxCallsPerStep,
      maxIdBytes: this.admission.caps.callIdBytes,
      maxInputBytes: limits.maxToolInputBytes,
      exposure: step.exposure,
      seenCallIds: this.seenCallIds,
      attemptsLeft: this.budget.attemptsLeft(step.final),
    });
  }

  private mixed(calls: readonly ProposedCall[]): boolean {
    return (
      calls.length > 1 &&
      calls.some((call) => call.toolName === this.submission)
    );
  }

  /** AGT-29: a submission must be alone; no call of the batch runs. */
  private refuseMixed(
    calls: readonly ProposedCall[],
    first: number,
  ): Continuing[] {
    this.effects.skip(first, calls.length);
    return calls.map(() => ({
      kind: 'recoverable',
      code: 'submission-not-alone',
    }));
  }

  /** AGT-14 to AGT-20, AGT-28, AGT-32: run the calls serially; stop at the first stopping outcome. */
  private async invokeAll(
    calls: readonly ProposedCall[],
    first: number,
  ): Promise<Continuing[] | TurnOutcome> {
    const results: Continuing[] = [];
    for (const [i, call] of calls.entries()) {
      const outcome = this.halted() ?? (await this.invoke(call, first + i));
      if (typeof outcome === 'string') {
        this.effects.skip(first + i, calls.length - i);
        return this.finish(outcome);
      }
      const stop = this.effects.settle(outcome, call.toolName, first + i);
      if (stop !== undefined) {
        this.effects.skip(first + i + 1, calls.length - i - 1);
        return this.finish(stop);
      }
      if (outcome.kind !== 'ok' && outcome.kind !== 'recoverable') {
        return this.finish('effect-failed');
      }
      if (outcome.kind === 'ok' && call.toolName === this.submission) {
        return this.finish('ok', { submitted: outcome.output });
      }
      results.push(outcome);
    }
    return results;
  }

  /** One call through the port; a throw is an unknown effect (AGT-18). */
  private async invoke(
    call: ProposedCall,
    ordinal: number,
  ): Promise<ToolOutcome> {
    const effectKey = this.effects.key(ordinal);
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
}

export async function runTurn(
  definition: TurnDefinition,
  admitted: AdmittedTurn,
  ports: TurnPorts,
): Promise<TurnOutcome> {
  const admission = admit(definition, admitted);
  if (typeof admission === 'string') {
    return {
      code: admission,
      notInvoked: [],
      effects: { applied: [], unresolved: [] },
      usage: { steps: 0, toolAttempts: 0, inputTokens: 0, outputTokens: 0 },
    };
  }
  return new Turn(admission, ports).run();
}
