import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import type { StepSource } from '@offscreen/model-execution';
import type { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type { AttemptExecution } from '../../../attempts/attempt.types.js';
import type {
  FundedStepOptions,
  SpendingService,
} from '../../../spending/spending.service.js';
import type { FailureReason } from '../../../schemas/shapes.schema.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { StoryHostClient } from '../../../story/story-host.client.js';
import type { Mode } from '../../../story/story-play.types.js';
import type { BriefedToolContext } from '../../../tools/story-tool.types.js';
import type { ToolCallService } from '../tool-calls/tool-call.service.js';
import type { ModelStepAnswer } from '../turn.types.js';
import { requireWriterModel } from './writer-model.rules.js';
import type { WriterModels } from './writer-model.types.js';

type ModelAnswer = Parameters<NonNullable<StepSource['onResult']>>[0];
type FailedAnswer = Extract<ModelAnswer, { kind: 'failed' }>;

/** The turn that asks for a model call. */
export interface AskingTurn {
  readonly attempt: RunningAttempt;
  readonly cancellation: AttemptCancellation;
  /** What its tools are bound with. */
  readonly scope: BriefedToolContext;
}

/** One model step of an attempt, as plain data. */
export interface ModelStepInput extends AttemptExecution {
  /** What its tools are bound with. */
  readonly scope: BriefedToolContext;
  readonly request: StepRequest;
}

/** One paid model step of a turn and what its answer causes (SP-58, SP-60). */
export class ModelStepService {
  constructor(
    private readonly attempts: Pick<
      AttemptService,
      'readOwned' | 'stopIfWithdrawn' | 'mayContinue'
    >,
    private readonly spending: Pick<SpendingService, 'fundModelSteps'>,
    private readonly models: WriterModels,
    private readonly host: Pick<StoryHostClient, 'openPreview'>,
    private readonly toolCalls: Pick<
      ToolCallService,
      'bind' | 'bindWas' | 'recordNotInvoked'
    >,
  ) {}

  /** Refuses a mode this Worker has no route for (SP-202). */
  requireWriter(mode: Mode): void {
    requireWriterModel(this.models, mode);
  }

  async generate(
    _input: ModelStepInput,
    _signal: AbortSignal,
  ): Promise<ModelStepAnswer> {
    return await Promise.reject(new Error('not built'));
  }

  async generateWas(
    turn: AskingTurn,
    request: StepRequest,
  ): Promise<ModelStepAnswer> {
    const { attempt, cancellation } = turn;
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    let failure: FailureReason | undefined;
    const observation = await this.callModel(turn, request, async (answer) => {
      failure = answer.reason;
      await this.recordUnusedCalls(attempt, request.stepId, answer);
    });
    cancellation.throwIfStoppedFromOutside();
    return {
      observation,
      ...(failure !== undefined && { failure }),
      withdrawn: cancellation.wasStopped,
    };
  }

  /** `onFailed` tells the rest of Story Play of a failed answer; the turn reads only the recorded call. */
  private async callModel(
    turn: AskingTurn,
    request: StepRequest,
    onFailed: (answer: FailedAnswer) => Promise<void>,
  ): Promise<StepObservation> {
    const { attempt, cancellation } = turn;
    const { invoker, route, quote, maxOutputTokens, prices } =
      requireWriterModel(this.models, attempt.mode);
    const toolsFor = await this.describeTools(turn);
    const callFunded = this.spending.fundModelSteps(attempt, invoker, {
      admit: (tx) => this.attempts.mayContinue(tx, attempt),
      route,
      quote,
      maxOutputTokens,
      prices,
      toolsFor,
      signal: cancellation.signal,
      traceAttributes: {
        'offscreen.story.id': attempt.storyId,
        'offscreen.story.attempt.id': attempt.attemptId,
      },
      preview: this.host.openPreview(
        attempt.attemptId,
        this.stepNumber(request.stepId),
      ),
      onResult: async (answer) => {
        if (answer.kind === 'failed') {
          await onFailed(answer);
        }
      },
    });
    return await callFunded(request);
  }

  /** The definitions of the tools the attempt's scope binds, for the names a step offers (SP-54). */
  private async describeTools({
    attempt,
    cancellation,
    scope,
  }: AskingTurn): Promise<FundedStepOptions['toolsFor']> {
    const { signal } = cancellation;
    const { bindings } = await this.toolCalls.bindWas({
      ...scope,
      attempt,
      signal,
    });
    return (exposure) =>
      Object.fromEntries(
        exposure.map((name) => [name, this.define(bindings, name)]),
      );
  }

  private define(bindings: readonly LocalToolBinding[], name: string) {
    const binding = bindings.find((bound) => bound.name === name);
    if (binding === undefined) {
      throw new Error(`tool is not admitted: ${name}`);
    }
    return binding.definition;
  }

  /** The tool calls of an answer that is not used are recorded as never run (SP-69). */
  private async recordUnusedCalls(
    attempt: RunningAttempt,
    stepId: string,
    { unusedCalls = [] }: FailedAnswer,
  ): Promise<void> {
    const step = this.stepNumber(stepId);
    await this.toolCalls.recordNotInvoked(
      attempt,
      unusedCalls.map((call) => ({
        effectKey: `step-${String(step)}:${call.toolCallId}`,
        tool: call.toolName,
        input: call.input,
      })),
    );
  }

  /** The turn names its steps `…s<n>`. */
  private stepNumber(stepId: string): number {
    return Number(stepId.slice(stepId.lastIndexOf('s') + 1));
  }
}
