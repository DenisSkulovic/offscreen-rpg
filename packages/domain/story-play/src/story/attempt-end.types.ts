import type { AgentTracing } from '@offscreen/observability/agent-tracing';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { Mode, StepKind } from './story-play.types.js';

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
  readonly outcome: 'published' | 'failed';
  /** Why it failed (SP-46); absent once published. */
  readonly reason?: FailureReason;
  /** The totals of SP-227, as Usage holds them when the report is made. */
  readonly modelCalls?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly costEstimatedCalls?: number;
  readonly toolCalls?: number;
  readonly refusedCalls?: number;
}

/** The trace of an ended attempt, with a child for each of its model calls (SP-481). */
export type AttemptRecord = Parameters<AgentTracing['record']>[0];

/** What makes each thing that is told of an attempt's end; nothing where there is no such attempt. */
export interface AttemptEndMakers {
  readonly report: () => Promise<AttemptEndReport | undefined>;
  readonly record: () => Promise<AttemptRecord | undefined>;
}
