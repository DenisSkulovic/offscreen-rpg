import type { AttemptService } from '../attempts/attempt.service.js';
import type { BriefingService } from './briefing/briefing.service.js';
import type { ModelStepService } from './turn/model-step/model-step.service.js';
import type { ToolCallService } from './turn/tool-calls/tool-call.service.js';
import type { PublicationService } from './publication/publication.service.js';
import type { StorytellerTurnService } from './turn/storyteller-turn.service.js';

/** An attempt to write a passage, the Workflow run that runs it and that run's cancellation. */
export interface AttemptRun {
  readonly attemptId: string;
  readonly executionRef: string;
  readonly signal: AbortSignal;
}

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed' }
  /** Not ended here: another execution owns the attempt, or recovery finishes it. */
  | { readonly state: 'left'; readonly reason: string };

/** Writes a passage: the Storyteller takes its turn, and what it submits is published. */
export class WritePassageService {
  constructor(
    private readonly attempts: Pick<
      AttemptService,
      'begin' | 'stopIfWithdrawn' | 'fail'
    >,
    private readonly briefing: Pick<
      BriefingService,
      'matchesAdmitted' | 'readToolScope' | 'compose'
    >,
    private readonly toolCalls: Pick<ToolCallService, 'bind'>,
    private readonly modelStep: Pick<
      ModelStepService,
      'requireWriter' | 'generate'
    >,
    private readonly publication: Pick<PublicationService, 'publish'>,
    private readonly turn: Pick<StorytellerTurnService, 'conduct'>,
  ) {}

  /** May be called again for the same attempt: it continues, or publishes what was already sealed (SP-50). */
  write(run: AttemptRun): Promise<AttemptEnd> {
    const parts = [this.attempts, this.briefing, this.toolCalls];
    const rest = [this.modelStep, this.publication, this.turn];
    throw new Error(
      `not built: ${run.attemptId} ${String(parts.length + rest.length)}`,
    );
  }
}
