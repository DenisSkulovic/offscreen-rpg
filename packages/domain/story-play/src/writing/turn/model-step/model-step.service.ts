import type { StepRequest } from '@offscreen/agents/turn';
import type { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type { SpendingService } from '../../../spending/spending.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { StoryHostClient } from '../../../story/story-host.client.js';
import type { Mode } from '../../../story/story-play.types.js';
import type { ToolCallService } from '../tool-calls/tool-call.service.js';
import type { BriefedToolContext } from '../../../tools/story-tool.types.js';
import type { ModelStepAnswer } from '../turn.types.js';
import { requireWriterModel } from './writer-model.rules.js';
import type { WriterModels } from './writer-model.types.js';

/** The turn that asks for a model call. */
export interface AskingTurn {
  readonly attempt: RunningAttempt;
  readonly cancellation: AttemptCancellation;
  readonly scope: BriefedToolContext;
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
    private readonly host: Pick<StoryHostClient, 'openPreview'>,
    private readonly toolCalls: Pick<
      ToolCallService,
      'bind' | 'recordNotInvoked'
    >,
  ) {}

  /** Refuses a mode this Worker has no route for (SP-202). */
  requireWriter(mode: Mode): void {
    requireWriterModel(this.models, mode);
  }

  generate(turn: AskingTurn, request: StepRequest): Promise<ModelStepAnswer> {
    const parts = [this.attempts, this.spending, this.host, this.toolCalls];
    throw new Error(
      `not built: ${turn.attempt.attemptId} ${request.stepId} ${String(parts.length)}`,
    );
  }
}
