import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import { attemptIdentity } from '../attempt/telemetry.js';
import type {
  AttemptOperationService,
  FundedStepOptions,
} from '../spending/attempt-operation.service.js';
import type { AttemptCancellation } from './attempt-cancellation.state.js';
import type { AttemptPermissionService } from './attempt-permission.service.js';
import type { ModelAnswerService } from './model-answer.service.js';
import type { ModelStepsState } from './model-steps.state.js';
import type { RunningAttempt } from './running-attempt.types.js';
import { requireWriterModel, type WriterModels } from './writer-model.rules.js';

/** The turn that asks for a model call. */
export interface AskingTurn {
  readonly attempt: RunningAttempt;
  readonly cancellation: AttemptCancellation;
  readonly steps: ModelStepsState;
  readonly toolsFor: FundedStepOptions['toolsFor'];
}

/** Asks the model for the next step of a turn, paid for from the attempt's operation (SP-58, SP-60). */
export class ModelStepService {
  constructor(
    private readonly operations: AttemptOperationService,
    private readonly models: WriterModels,
    private readonly permission: AttemptPermissionService,
    private readonly answers: ModelAnswerService,
  ) {}

  async generate(
    turn: AskingTurn,
    request: StepRequest,
  ): Promise<StepObservation> {
    const { attempt, cancellation, steps } = turn;
    await this.permission.stopIfWithdrawn(attempt, cancellation);
    steps.startStep(request.stepId);
    try {
      return await this.callModel(turn, request);
    } catch (error) {
      steps.recordCrash(error);
      throw error;
    }
  }

  private async callModel(
    { attempt, cancellation, steps, toolsFor }: AskingTurn,
    request: StepRequest,
  ): Promise<StepObservation> {
    const { invoker, route, quote, prices } = requireWriterModel(
      this.models,
      attempt.mode,
    );
    const callFunded = this.operations.fundModelSteps(attempt, invoker, {
      admit: (tx) => this.permission.mayContinue(tx, attempt),
      route,
      quote,
      prices,
      toolsFor,
      signal: cancellation.signal,
      traceAttributes: attemptIdentity(attempt),
      onResult: (answer) => this.answers.receive(attempt, answer, steps),
    });
    return await callFunded(request);
  }
}
