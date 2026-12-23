import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import type { StepSource } from '@offscreen/model-execution';
import type { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type {
  FundedStepOptions,
  SpendingService,
} from '../../../spending/spending.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { StoryHostClient } from '../../../story/story-host.client.js';
import type { Mode } from '../../../story/story-play.types.js';
import type { ModelStepsState } from './model-steps.state.js';
import { requireWriterModel } from './writer-model.rules.js';
import type { WriterModels } from './writer-model.types.js';

type ModelAnswer = Parameters<NonNullable<StepSource['onResult']>>[0];
type FailedAnswer = Extract<ModelAnswer, { kind: 'failed' }>;

/** The turn that asks for a model call. */
export interface AskingTurn {
  readonly attempt: RunningAttempt;
  readonly cancellation: AttemptCancellation;
  readonly steps: ModelStepsState;
  readonly toolsFor: FundedStepOptions['toolsFor'];
  /** Records the calls of an answer that is not used as never run (SP-69). */
  readonly recordNotInvoked: (
    calls: readonly {
      readonly effectKey: string;
      readonly tool: string;
      readonly input: unknown;
    }[],
  ) => Promise<void>;
}

/** One paid model step of a turn and what its answer causes (SP-58, SP-60). */
export class ModelStepService {
  constructor(
    private readonly attempts: Pick<
      AttemptService,
      'stopIfWithdrawn' | 'mayContinue'
    >,
    private readonly spending: Pick<SpendingService, 'fundModelSteps'>,
    private readonly models: WriterModels,
    private readonly host: Pick<StoryHostClient, 'offerPreview'>,
  ) {}

  /** Refuses a mode this Worker has no route for (SP-202). */
  requireWriter(mode: Mode): void {
    requireWriterModel(this.models, mode);
  }

  async generate(
    turn: AskingTurn,
    request: StepRequest,
  ): Promise<StepObservation> {
    const { attempt, cancellation, steps } = turn;
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    steps.startStep(request.stepId);
    try {
      return await this.callModel(turn, request);
    } catch (error) {
      steps.recordCrash(error);
      throw error;
    }
  }

  private async callModel(
    turn: AskingTurn,
    request: StepRequest,
  ): Promise<StepObservation> {
    const { attempt, cancellation, toolsFor } = turn;
    const { invoker, route, quote, prices } = requireWriterModel(
      this.models,
      attempt.mode,
    );
    const callFunded = this.spending.fundModelSteps(attempt, invoker, {
      admit: (tx) => this.attempts.mayContinue(tx, attempt),
      route,
      quote,
      prices,
      toolsFor,
      signal: cancellation.signal,
      traceAttributes: {
        'offscreen.story.id': attempt.storyId,
        'offscreen.story.attempt.id': attempt.attemptId,
      },
      onResult: (answer) => this.receive(turn, answer),
    });
    return await callFunded(request);
  }

  /** Tells the rest of Story Play what a model answered; the turn itself reads only the recorded call. */
  private async receive(turn: AskingTurn, answer: ModelAnswer): Promise<void> {
    if (answer.kind === 'accepted') {
      await this.host.offerPreview(turn.attempt.attemptId, answer.resultText);
    }
    if (answer.kind === 'failed') {
      turn.steps.recordFailure(answer.reason);
      await this.recordUnusedCalls(turn, answer);
    }
  }

  /** The tool calls of an answer that is not used are recorded as never run (SP-69). */
  private async recordUnusedCalls(
    { steps, recordNotInvoked }: AskingTurn,
    { unusedCalls = [] }: FailedAnswer,
  ): Promise<void> {
    await recordNotInvoked(
      unusedCalls.map((call) => ({
        effectKey: `step-${String(steps.currentStep)}:${call.toolCallId}`,
        tool: call.toolName,
        input: call.input,
      })),
    );
  }
}
