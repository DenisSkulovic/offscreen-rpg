// The Activity contract as the Workflows see it (DUR §9). Types only: nothing here exists at
// runtime, so a Workflow may import it. No input names an executor or a Run: each Activity
// derives them from its own `Context.current().info`. Control Activities take ids; the turn
// ports carry the Agents types, whose content DUR §9 sends as encrypted payloads.
import type {
  StepObservation,
  StepRequest,
  ToolOutcome,
  TurnPorts,
} from '@offscreen/agents/turn';
import type { FinanceResult } from '@offscreen/usage/composition';
import type {
  admitOpeningInTransaction,
  OpeningAdvanceResult,
} from '../admission/opening.js';
import type { CloseAttemptInput, ClosedAttempt } from '../attempts/close.js';
import type { PublishedAttempt } from '../attempts/publish.js';
import type { RecoveredStep, RecoverStepInput } from '../steps/recover.js';
import type { ReleasedStep, ReleaseUnsentStepInput } from '../steps/release.js';

interface PortActivityInput {
  readonly storyId: string;
  readonly attemptId: string;
}

export interface GenerateStepActivityInput extends PortActivityInput {
  readonly request: StepRequest;
}

export interface ToolActivityInput extends PortActivityInput {
  readonly call: Parameters<TurnPorts['invokeTool']>[0];
}

export interface StoryPlayActivities {
  generateStep(input: GenerateStepActivityInput): Promise<StepObservation>;
  invokeTool(input: ToolActivityInput): Promise<ToolOutcome>;
  /** The `submit_proposal` call. */
  seal(input: ToolActivityInput): Promise<ToolOutcome>;
  recoverStep(
    input: Omit<RecoverStepInput, 'executorRef'>,
  ): Promise<RecoveredStep>;
  releaseStep(
    input: Omit<ReleaseUnsentStepInput, 'executorRef' | 'run'>,
  ): Promise<FinanceResult<ReleasedStep>>;
  closeFinance(
    input: Omit<CloseAttemptInput, 'executorRef'>,
  ): Promise<FinanceResult<ClosedAttempt>>;
  publish(input: { readonly attemptId: string }): Promise<PublishedAttempt>;
  admitOpening(
    input: Parameters<typeof admitOpeningInTransaction>[3],
  ): Promise<FinanceResult<OpeningAdvanceResult>>;
  /** One bounded reconciliation pass. */
  reconcile(): Promise<void>;
}
