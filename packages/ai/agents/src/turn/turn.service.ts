// The agent turn (AGT-1, AGT-5 to AGT-34, AGT-67, AGT-68): deterministic, Workflow-safe code over
// ports. Each step is planned and generated; its answer is taken, or its batch of proposed calls is
// admitted whole or refused whole and run serially, the submission last.
import type { ModelMessage } from 'ai';
import type { Rejection } from '../context/context.types.js';
import { jsonBytes } from '../canonical-json.mapper.js';
import {
  acceptResponse,
  labelCalls,
  relabel,
} from '../context/response.rules.js';
import {
  toolResultMessage,
  type Continuing,
} from '../context/tool-result.mapper.js';
import type {
  ProposedCall,
  StepObservation,
  ToolOutcome,
  TurnPorts,
} from '../ports/ports.types.js';
import { admit } from './admission.rules.js';
import type { AdmittedTurn, TurnDefinition } from './admission.types.js';
import type { Step } from './budget.state.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import {
  answerMeaning,
  batchRefusal,
  findRepeated,
  findUnoffered,
  rejected,
  unsuccessful,
  type BatchRefusal,
  type Correctable,
} from './step.rules.js';
import {
  attemptsExceeded,
  finalInstructions,
  heldBack,
  idRepeated,
  notOffered,
  severalSubmissions,
  tooManyCalls,
  toolReminder,
} from './turn-wording.rules.js';
import { TurnState } from './turn.state.js';

type Planned = Step & Readonly<{ exposure: readonly string[] }>;
type Answer = Extract<StepObservation, { kind: 'answer' }>;
type Proposals = Extract<StepObservation, { kind: 'proposals' }>;

type Refused = Extract<ToolOutcome, { kind: 'recoverable' }>;
type Ended = Readonly<{
  code: TurnCode;
  accepted?: Partial<Pick<TurnOutcome, 'submitted'>>;
}>;

/** The results to join the context with, or how the batch ended the turn. */
type Ran = readonly Continuing[] | Ended;

/** The batch as it runs: each call's result stands at its place in the proposal (AGT-15). */
type Batch = Readonly<{
  turn: TurnState;
  calls: readonly ProposedCall[];
  first: number;
  results: Continuing[];
}>;

type Refusal = Readonly<{
  /** The ordinal of the first call refused. */
  first: number;
  code: Correctable | 'submission-not-run' | 'several-submissions';
  detail: string;
}>;

type RefusedBatch = Readonly<{
  calls: readonly ProposedCall[];
  /** The accepted response messages of its step. */
  response: readonly ModelMessage[];
  code: Correctable;
  step: Planned;
}>;

type Explained = Pick<RefusedBatch, 'calls' | 'code' | 'step'> &
  Readonly<{ repeated: readonly number[] }>;

type Accepted = Partial<Pick<TurnOutcome, 'answer' | 'object' | 'submitted'>>;
/** What the turn does next: stop with an outcome, or carry on. */
type Next = TurnOutcome | undefined;

export class TurnService {
  constructor(private readonly ports: TurnPorts) {}

  async takeTurn(
    definition: TurnDefinition,
    admitted: AdmittedTurn,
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
    const turn = new TurnState(admission);
    for (;;) {
      const step = this.planStep(turn);
      if (typeof step === 'string') {
        return this.finish(turn, step);
      }
      const observed = await this.generate(turn, step);
      if (typeof observed === 'string') {
        return this.finish(turn, observed);
      }
      const next =
        observed.kind === 'answer'
          ? this.takeAnswer(turn, observed, step)
          : await this.takeBatch(turn, observed, step);
      if (next !== undefined) {
        return next;
      }
    }
  }

  private finish(
    turn: TurnState,
    code: TurnCode,
    accepted: Accepted = {},
  ): TurnOutcome {
    return {
      code,
      ...(code === 'ok' ? accepted : {}),
      ...turn.effects.record(),
      usage: turn.budget.usage(),
    };
  }

  /** AGT-26 to AGT-30. */
  private takeAnswer(turn: TurnState, observed: Answer, step: Planned): Next {
    const { terminal } = turn.admission.definition;
    const meaning = answerMeaning(terminal, step.final, observed);
    if (meaning === 'continue') {
      return this.continueAfterText(turn, observed);
    }
    if (meaning === 'text' && typeof observed.text === 'string') {
      return this.finish(turn, 'ok', { answer: observed.text });
    }
    return meaning === 'object' && observed.object !== undefined
      ? this.finish(turn, 'ok', { object: observed.object })
      : this.finish(turn, 'invalid-answer');
  }

  /** AGT-81, AGT-105: a text answer is reminded while the limit allows, else the turn finishes. */
  private continueAfterText(turn: TurnState, observed: Answer): Next {
    const { caps, limits } = turn.admission;
    const said = acceptResponse(observed.responseMessages, [], caps);
    if (typeof said === 'string') {
      return this.finish(turn, rejected(said));
    }
    if (turn.reminded >= (limits.textReminders ?? 0)) {
      turn.budget.finishNext();
      return this.join(turn, said);
    }
    turn.reminded += 1;
    return this.join(turn, [...said, toolReminder(String(turn.submission))]);
  }

  /** AGT-9 to AGT-13, AGT-22, AGT-29: admit the batch and its response whole, then run it. */
  private async takeBatch(
    turn: TurnState,
    { calls, responseMessages }: Proposals,
    step: Planned,
  ): Promise<Next> {
    const { caps } = turn.admission;
    const refusal = this.admitBatch(turn, calls, step);
    if (refusal === 'invalid-proposal') {
      return this.finish(turn, refusal);
    }
    const response = acceptResponse(responseMessages, calls, caps);
    if (typeof response === 'string') {
      return this.finish(turn, rejected(response));
    }
    if (refusal !== undefined) {
      const batch = { calls, response, code: refusal, step };
      return this.joinRefused(turn, batch);
    }
    this.useIds(turn, calls);
    const ran = await this.runCalls(turn, calls);
    if ('code' in ran) {
      return this.finish(turn, ran.code, ran.accepted);
    }
    const toolMessage = toolResultMessage(calls, ran, caps);
    return this.join(
      turn,
      typeof toolMessage === 'string'
        ? toolMessage
        : [...response, toolMessage],
    );
  }

  /** A batch refused whole: nothing runs, and it joins with its refusals under labels a supplier takes. */
  private joinRefused(
    turn: TurnState,
    { calls, response, code, step }: RefusedBatch,
  ): Next {
    const repeated = findRepeated(calls, turn.seenCallIds);
    const refused = this.refuseBatch(turn, { calls, code, step, repeated });
    const labelled = labelCalls(calls, {
      step: step.number,
      usedIds: turn.seenCallIds,
      repeated,
      toolNames: turn.admission.definition.tools.map((tool) => tool.name),
    });
    this.useIds(turn, [...calls, ...labelled]);
    const results = toolResultMessage(labelled, refused, turn.admission.caps);
    return this.join(
      turn,
      typeof results === 'string'
        ? results
        : [...relabel(response, labelled), results],
    );
  }

  /** AGT-187. */
  private useIds(turn: TurnState, calls: readonly ProposedCall[]): void {
    calls.forEach((call) => turn.seenCallIds.add(call.toolCallId));
  }

  /** Adds messages to the context, or names why they cannot join it (AGT-21, AGT-24). */
  private join(
    turn: TurnState,
    added: readonly ModelMessage[] | Rejection,
  ): Next {
    if (typeof added === 'string') {
      return this.finish(turn, rejected(added));
    }
    turn.messages = [...turn.messages, ...added];
    const bytes = jsonBytes({
      instructions: turn.admission.instructions,
      messages: turn.messages,
    });
    return bytes === undefined || bytes > turn.admission.caps.stepBytes
      ? this.finish(turn, 'context-limit')
      : undefined;
  }

  /** Why the turn stops before its next port call, if it does. */
  private findHalt(deadlineAt: number): TurnCode | undefined {
    if (this.ports.isCancelled()) {
      return 'cancelled';
    }
    return this.ports.now() >= deadlineAt ? 'deadline' : undefined;
  }

  /** The next step and the tools it exposes, or why the turn stops first (AGT-32, AGT-33, AGT-115). */
  private planStep(turn: TurnState): Planned | TurnCode {
    const step =
      this.findHalt(turn.admission.limits.deadlineAt) ??
      turn.budget.plan(this.ports.now());
    if (typeof step === 'string') {
      return step;
    }
    const exposure = step.final
      ? [turn.submission].filter((name): name is string => name !== undefined)
      : turn.admission.definition.tools.map((tool) => tool.name);
    return { ...step, exposure };
  }

  /** AGT-5 to AGT-7, AGT-18, AGT-87 to AGT-89: one generation request, its failures, and its counted usage. */
  private async generate(
    turn: TurnState,
    step: Planned,
  ): Promise<Answer | Proposals | TurnCode> {
    const { instructions, limits, definition, turnId } = turn.admission;
    const stepId = `${turnId}:s${String(step.number)}`;
    const observed = await this.ports.generateStep({
      stepId,
      instructions: step.final
        ? finalInstructions(instructions, turn.submission)
        : instructions,
      messages: turn.messages,
      exposure: step.exposure,
      finalOnly: step.final,
      terminal: definition.terminal,
      remaining: {
        deadlineAt: limits.deadlineAt,
        inputTokens: step.inputOffered,
        outputTokens: step.outputOffered,
      },
    });
    if (observed.kind !== 'answer' && observed.kind !== 'proposals') {
      return unsuccessful(observed);
    }
    turn.budget.count(observed.usage, step);
    if (observed.kind === 'proposals') {
      turn.effects.propose(stepId, observed.calls);
    }
    return this.findHalt(limits.deadlineAt) ?? observed;
  }

  /** Why the batch is refused whole, or undefined when it is admitted (AGT-9 to AGT-13). */
  private admitBatch(
    turn: TurnState,
    calls: unknown,
    step: Planned,
  ): BatchRefusal {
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

  /** AGT-80, AGT-183: no attempt is reserved; each call is told with the ordinal it would have had. */
  private refuseBatch(
    turn: TurnState,
    batch: Explained,
  ): readonly Continuing[] {
    const { calls, code } = batch;
    const detail = this.explain(turn, batch);
    const first = turn.budget.toolAttempts;
    return this.refuseEach(calls, { first, code, detail });
  }

  /** What was wrong with a refused batch. */
  private explain(
    turn: TurnState,
    { calls, code, step, repeated }: Explained,
  ): string {
    switch (code) {
      case 'tool-not-offered':
        return notOffered(findUnoffered(calls, step.exposure), step.exposure);
      case 'call-id-repeated':
        return idRepeated(repeated);
      case 'too-many-calls':
        return tooManyCalls(
          calls.length,
          turn.admission.limits.maxCallsPerStep,
        );
      case 'tool-limit':
        return attemptsExceeded(
          calls.length,
          turn.budget.attemptsLeft(step.final),
        );
    }
  }

  /** AGT-14, AGT-29, AGT-107: the other calls in proposal order, then the one submission if they all gave `ok`. */
  private async runCalls(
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
      for (const submission of submissions) {
        const detail = severalSubmissions(submissions.length);
        this.refuseSubmission(batch, submission, 'several-submissions', detail);
      }
    }
    for (const [i, call] of order) {
      const failed =
        call.toolName === turn.submission ? this.listFailedCalls(batch) : [];
      if (failed.length > 0) {
        const detail = heldBack(failed);
        this.refuseSubmission(batch, [i, call], 'submission-not-run', detail);
        continue;
      }
      const ended = await this.runCall(batch, i, call);
      if (ended !== undefined) {
        return ended;
      }
    }
    return batch.results;
  }

  /** The calls of the batch that did not succeed, each named in words. */
  private listFailedCalls({ calls, results }: Batch): string[] {
    return calls.flatMap((call, i) => {
      const result = results[i];
      return result?.kind === 'recoverable'
        ? [`${call.toolName} (call ${String(i + 1)}: ${result.code})`]
        : [];
    });
  }

  /** Runs one call into its place; returns how the turn ends, if it does. */
  private async runCall(
    { turn, first, results }: Batch,
    i: number,
    call: ProposedCall,
  ): Promise<Ended | undefined> {
    const outcome =
      this.findHalt(turn.admission.limits.deadlineAt) ??
      (await this.invoke(turn, call, first + i));
    if (typeof outcome === 'string') {
      return { code: outcome };
    }
    const settled = turn.effects.settle(outcome, call.toolName, first + i);
    if (typeof settled === 'string') {
      return { code: settled };
    }
    if (settled.kind === 'ok' && call.toolName === turn.submission) {
      return { code: 'ok', accepted: { submitted: settled.output } };
    }
    results[i] = settled;
    return undefined;
  }

  /** One call through the port; what it throws is the caller's to judge (AGT-18). */
  private async invoke(
    turn: TurnState,
    call: ProposedCall,
    ordinal: number,
  ): Promise<ToolOutcome> {
    const effectKey = turn.effects.key(ordinal);
    turn.effects.reach(call);
    return await this.ports.invokeTool({
      ordinal,
      effectKey,
      toolName: call.toolName,
      toolCallId: call.toolCallId,
      input: call.input,
    });
  }

  /** AGT-80, AGT-107, AGT-108: a submission that does not run is told and answered in words. */
  private refuseSubmission(
    { first, results }: Batch,
    [i, call]: readonly [number, ProposedCall],
    code: 'submission-not-run' | 'several-submissions',
    detail: string,
  ): void {
    results[i] = this.refuseCall(call, { first: first + i, code, detail });
  }

  /** AGT-80: the results of calls that do not run, in their order. */
  private refuseEach(
    calls: readonly ProposedCall[],
    { first, code, detail }: Refusal,
  ): Refused[] {
    return calls.map((call, i) =>
      this.refuseCall(call, { first: first + i, code, detail }),
    );
  }

  /** The result of one call that does not run, told to the consumer first. Its report never changes the turn. */
  private refuseCall(
    call: ProposedCall,
    { first, code, detail }: Refusal,
  ): Refused {
    try {
      this.ports.callRefused?.({
        ordinal: first,
        toolName: call.toolName,
        code,
      });
    } catch {
      // A consumer's failure is its own.
    }
    return { kind: 'recoverable', code, detail };
  }
}
