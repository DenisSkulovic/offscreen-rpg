// The Activity contract as the Workflows see it (DUR §9). Types only: nothing here exists at
// runtime, so a Workflow may import it. No input names an executor or a Run: each Activity
// derives them from its own `Context.current().info`. Control Activities take ids; the turn
// ports carry the Agents types, whose content DUR §9 sends as encrypted payloads.
import type {
  StepObservation,
  StepRequest,
  ToolOutcome,
  TurnDefinition,
  TurnPorts,
} from '@offscreen/agents/turn';
import type { OpeningAdvanceResult } from '../commands/continue-opening.js';
import type { ClosedAttempt } from '../writing/attempts/close.js';
import type { PublishedAttempt } from '../publication/publish-attempt.js';
import type { StepSettlement } from '../writing/steps/settlement-report.js';
import type { RecoveredStep } from '../writing/steps/recover.js';
import type { ReleasedStep } from '../writing/steps/release.js';
import type { ReadObservation } from '../writing/tools/read-observations.js';

interface PortActivityInput {
  readonly storyId: string;
  readonly attemptId: string;
}

export interface GenerateStepActivityInput extends PortActivityInput {
  readonly request: StepRequest;
  /** 1, and one higher only after the previous try was released unsent. */
  readonly try: number;
}

export interface ToolActivityInput extends PortActivityInput {
  readonly call: Parameters<TurnPorts['invokeTool']>[0];
  /**
   * What the writer had read as of the last tool result the Workflow received; empty on the
   * first call. Never part of the model's input.
   */
  readonly observations: readonly ReadObservation[];
}

export interface ToolActivityResult {
  readonly outcome: ToolOutcome;
  /** What the writer has read after this call. */
  readonly observations: readonly ReadObservation[];
}

export type BoundMission =
  | {
      readonly kind: 'bound';
      readonly storyId: string;
      readonly turnId: string;
      readonly deadlineAt: number;
      readonly admissionId: string;
      readonly purpose: 'initialization' | 'opening' | 'continuation';
      readonly openingPolicy: 'continue' | 'hold' | null;
      readonly definition: TurnDefinition;
      readonly mission: string;
      readonly direction: string;
    }
  /** No turn may run; the Workflow abandons the attempt. */
  | { readonly kind: 'refused'; readonly reason: string };

export interface SkippedCall {
  readonly effectKey: string;
  readonly toolName: string;
  readonly toolVersion: string;
  readonly input: unknown;
}

export type ActivityFailureCode =
  'story_play_authority_denied' | 'story_play_activity_failed';

/** Which execution, and which story records, a report is about. */
export interface ActivityFacts {
  readonly workflowId?: string | undefined;
  readonly runId?: string | undefined;
  readonly activityId?: string | undefined;
  readonly storyId?: string;
  readonly attemptId?: string;
  /** The model step, and which try of it. */
  readonly step?: number;
  readonly try?: number;
  /** The tool call's position in the turn. */
  readonly toolCall?: number;
}

/** A returned result's own verdict, as code words. */
export interface ActivityOutcome {
  readonly storyId?: string;
  readonly outcome?: string;
  readonly reason?: string;
}

/**
 * What a host may record about one Activity execution: names, ids, numbers and code words,
 * never story text, tool input or output, or an error. `completed` means the Activity
 * returned, which includes a refusal or a held outcome; `outcome` and `reason` say which.
 */
export type ActivityReport = {
  readonly activity: keyof StoryPlayActivities;
} & ActivityFacts &
  (
    | { readonly event: 'started' }
    | ({
        readonly event: 'completed';
        readonly durationMs: number;
      } & ActivityOutcome)
    | { readonly event: 'cancelled'; readonly durationMs: number }
    | {
        readonly event: 'failed';
        readonly durationMs: number;
        readonly failureCode: ActivityFailureCode;
      }
    | ({ readonly event: 'settled' } & StepSettlement)
  );

export interface StoryPlayActivities {
  bind(input: { readonly attemptId: string }): Promise<BoundMission>;
  /** Closes an attempt whose turn never started, bound to this Run or to none. */
  abandon(input: {
    readonly attemptId: string;
    readonly failureCode: string;
  }): Promise<ClosedAttempt | undefined>;
  generateStep(input: GenerateStepActivityInput): Promise<StepObservation>;
  invokeTool(input: ToolActivityInput): Promise<ToolActivityResult>;
  /** The `submit_proposal` call. */
  seal(input: ToolActivityInput): Promise<ToolActivityResult>;
  recoverStep(
    input: PortActivityInput & { readonly stepId: string },
  ): Promise<RecoveredStep>;
  releaseStep(
    input: PortActivityInput & {
      readonly stepId: string;
      readonly try: number;
    },
  ): Promise<ReleasedStep>;
  recordNotInvoked(input: {
    readonly attemptId: string;
    readonly calls: readonly SkippedCall[];
  }): Promise<void>;
  closeFinance(input: {
    readonly attemptId: string;
    readonly outcome: { readonly failureCode: string };
  }): Promise<ClosedAttempt>;
  publish(input: { readonly attemptId: string }): Promise<PublishedAttempt>;
  admitOpening(input: {
    readonly initializationAdmissionId: string;
  }): Promise<OpeningAdvanceResult>;
  /** One bounded reconciliation pass. */
  reconcile(): Promise<void>;
}
