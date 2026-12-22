import type { Db, Tx } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import type { CostSupplier } from '@offscreen/model-execution';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { ConfigurationCapture } from '@offscreen/stories';
import type { UsageOperations } from '@offscreen/usage/composition';
import type { ChangeHub } from '../inspection/change-hub.js';
import type { RefusalCode } from '../schemas/refusals.js';
import type { Microusd } from '../schemas/shapes.js';
import type { WriterRoutes } from '../schemas/writer-routes.js';
import type { FailureReason } from '../attempt/context.js';
import type { HoldReason } from '../attempt/turn-result.js';

export type Mode = 'live' | 'scripted';
export type StepKind = 'opening' | 'continuation';

export interface StepPolicy {
  readonly cap: Microusd;
  readonly steps: number;
  readonly toolCalls: number;
  readonly tokens: number;
  readonly deadlineMs: number;
}
export interface ExecutionPolicy {
  readonly opening: Readonly<Record<Mode, StepPolicy>>;
  readonly continuation: Readonly<Record<Mode, StepPolicy>>;
}

/** The calls of the run that ended an attempt. */
export interface CallTally {
  toolCalls: number;
  refusedCalls: number;
}

/** What the host is told when an attempt reaches an end: identities and codes, no content (SP-224). */
export interface AttemptEndReport {
  readonly storyId: string;
  readonly attemptId: string;
  readonly stepKind: StepKind;
  readonly mode: Mode;
  readonly outcome: 'published' | 'failed' | 'held';
  /** Why it failed (SP-46) or which outcome is unknown; absent once published. */
  readonly reason?: FailureReason | HoldReason;
  /** The totals of SP-227, as Usage holds them when the report is made. */
  readonly modelCalls?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly costUnknownCalls?: number;
  readonly toolCalls?: number;
  readonly refusedCalls?: number;
}
type AttemptEndSink = (report: AttemptEndReport) => void | Promise<void>;

export interface StoryPlayConfig {
  readonly db: Db;
  /** Where Usage is reached: the real one unless a unit test gives its fake (USG-72). */
  readonly usage?: UsageOperations | undefined;
  readonly policy: ExecutionPolicy;
  /** The writer routes; admission declares the Usage route derived from the mode's route (SP-202). */
  readonly routes: WriterRoutes;
  readonly modes: readonly Mode[];
  readonly deployment: 'development' | 'release';
  startAttempt(attemptId: string): Promise<void>;
  notify(storyId: string): void | Promise<void>;
  /** Told of each end an attempt reaches, best effort; wired by the Worker (SP-224). */
  readonly attemptEnded?: AttemptEndSink;
  /** Development only: told of every notice, as the subscribers are (SP-148). */
  readonly changes?: ChangeHub;
  /** SP-211: absent where illustrations are not offered; a mode without a generator offers none. */
  readonly illustrations?: {
    readonly generators: Readonly<Partial<Record<Mode, ImageGenerator>>>;
    readonly storage: ObjectStorage;
    startIllustration(job: IllustrationJob): Promise<void>;
  };
  /** SP-221: whose records correct estimated costs; the Worker gives its routes' suppliers. */
  readonly suppliers?: readonly CostSupplier[] | undefined;
  readonly clock: () => Date;
}

/** What starts an illustration's Workflow: the record and the image job that makes it. */
export interface IllustrationJob {
  readonly illustrationId: string;
  readonly jobId: string;
}

export interface Actor {
  readonly userId: string;
}

export type Refusal =
  | {
      readonly refused: Exclude<RefusalCode, 'maximum_changed'>;
    }
  | { readonly refused: 'maximum_changed'; readonly maximum: Microusd };
export type Result<T> = T | Refusal;

/** Thrown inside a command's transaction so the whole body rolls back. */
export class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.refused);
    this.name = 'Refused';
  }
}

export const refuse = (
  refused: Exclude<RefusalCode, 'maximum_changed'>,
): Refusal => ({ refused });

/** The lock or the database was not available; the command did nothing. */
export class StoryPlayUnavailable extends Error {
  /** The refusal a host answers with; a code survives a second copy of this module, a class does not. */
  readonly code = 'unavailable';
  constructor(reason: string, options?: ErrorOptions) {
    super(`story play unavailable: ${reason}`, options);
    this.name = 'StoryPlayUnavailable';
  }
}

/** The commit was not acknowledged; the client repeats the command (SP-22). */
export class StoryPlayOutcomeUnknown extends Error {
  readonly code = 'outcome_unknown';
  constructor() {
    super('the command outcome is unknown; repeat the command');
    this.name = 'StoryPlayOutcomeUnknown';
  }
}

export type Capture = Omit<
  ConfigurationCapture,
  'direction' | 'storytellerPrompt'
> & { readonly ownStorytellerPrompt: boolean };

/**
 * A step keeps its captured configuration without the Story Prompt and the storyteller prompt,
 * which Stories owns; it says only whether the story has its own (SP-222, SP-146).
 */
export function captureOf(capture: ConfigurationCapture): Capture {
  const { direction: _direction, storytellerPrompt, ...rest } = capture;
  return { ...rest, ownStorytellerPrompt: storytellerPrompt !== null };
}

export type { Tx };
