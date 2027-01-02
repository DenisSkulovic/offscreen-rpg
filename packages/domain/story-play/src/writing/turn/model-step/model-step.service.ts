import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import type { StepSource } from '@offscreen/model-execution';
import { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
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
import type {
  WriterModel,
  WriterModels,
} from '../../../story/writer-model.types.js';

type ModelAnswer = Parameters<NonNullable<StepSource['onResult']>>[0];
type FailedAnswer = Extract<ModelAnswer, { kind: 'failed' }>;

/** One model step of an attempt, as plain data. */
export interface ModelStepInput extends AttemptExecution {
  /** What its tools are bound with. */
  readonly scope: BriefedToolContext;
  /** What its instructions were composed from when the attempt began (SP-475). */
  readonly instructionIds: StepSource['instructionIds'];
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
      'bind' | 'recordNotInvoked'
    >,
  ) {}

  /** Refuses a mode this Worker has no route for (SP-202). */
  requireWriter(mode: Mode): void {
    this.writerOf(mode);
  }

  async generate(
    { attemptId, executionRef, scope, instructionIds, request }: ModelStepInput,
    signal: AbortSignal,
  ): Promise<ModelStepAnswer> {
    const attempt = await this.attempts.readOwned(
      { attemptId, executionRef },
      scope.mode,
    );
    const cancellation = new AttemptCancellation(signal);
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    // Nothing is prepared or sent for an attempt that may not go on (SP-64).
    if (cancellation.wasStopped) {
      const observation = { kind: 'cancelled', code: 'cancelled' } as const;
      return { observation, withdrawn: true };
    }
    const bindings = await this.toolCalls.bind({
      ...scope,
      attempt,
      signal: cancellation.signal,
    });
    let failure: FailureReason | undefined;
    const observation = await this.callModel(attempt, request, {
      instructionIds,
      toolsFor: this.describeTools(bindings),
      signal: cancellation.signal,
      onFailed: async (answer) => {
        failure = answer.reason;
        await this.recordUnusedCalls(attempt, {
          stepId: request.stepId,
          bindings,
          answer,
        });
      },
    });
    cancellation.throwIfStoppedFromOutside();
    return {
      observation,
      ...(failure !== undefined && { failure }),
      withdrawn: false,
    };
  }

  private writerOf(mode: Mode): WriterModel {
    const model = this.models[mode];
    if (model === undefined) {
      throw new Error(`this Worker has no ${mode} route`);
    }
    return model;
  }

  /** `onFailed` tells the rest of Story Play of a failed answer; the turn reads only the recorded call. */
  private async callModel(
    attempt: RunningAttempt,
    request: StepRequest,
    {
      instructionIds,
      toolsFor,
      signal,
      onFailed,
    }: {
      readonly instructionIds: FundedStepOptions['instructionIds'];
      readonly toolsFor: FundedStepOptions['toolsFor'];
      readonly signal: AbortSignal;
      readonly onFailed: (answer: FailedAnswer) => Promise<void>;
    },
  ): Promise<StepObservation> {
    const { steps, route, quote, maxOutputTokens, prices } = this.writerOf(
      attempt.mode,
    );
    const callFunded = this.spending.fundModelSteps(attempt, steps, {
      admit: (tx) => this.attempts.mayContinue(tx, attempt),
      route,
      quote,
      maxOutputTokens,
      prices,
      instructionIds,
      toolsFor,
      signal,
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

  /** The definitions of the bound tools, for the names a step offers (SP-54). */
  private describeTools(
    bindings: readonly LocalToolBinding[],
  ): FundedStepOptions['toolsFor'] {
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

  /**
   * The tool calls of an answer that is not used are recorded as never run (SP-69, SP-250). A name
   * is kept when the turn has that tool, whether or not the step offered it.
   */
  private async recordUnusedCalls(
    attempt: RunningAttempt,
    {
      stepId,
      bindings,
      answer: { unusedCalls = [] },
    }: {
      readonly stepId: string;
      readonly bindings: readonly LocalToolBinding[];
      readonly answer: FailedAnswer;
    },
  ): Promise<void> {
    const names = new Set(bindings.map((binding) => binding.name));
    await this.toolCalls.recordNotInvoked(
      attempt,
      unusedCalls.map(({ toolName, input }, place) => ({
        effectKey: `${stepId}:c${String(place)}`,
        tool: names.has(toolName) ? toolName : 'unknown',
        input,
      })),
    );
  }

  /** The turn names its steps `…s<n>`. */
  private stepNumber(stepId: string): number {
    return Number(stepId.slice(stepId.lastIndexOf('s') + 1));
  }
}
