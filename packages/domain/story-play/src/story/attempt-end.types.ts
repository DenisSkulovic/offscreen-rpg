import type { ToolOutcome, TurnCode } from '@offscreen/agents/turn';
import type { AgentTracing } from '@offscreen/observability/agent-tracing';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { Mode, StepKind } from './story-play.types.js';

/** The calls of the run that ended an attempt. */
export interface CallTally {
  toolCalls: number;
  refusedCalls: number;
}

/** A call Agents refused without invoking it, and when (SP-226, SP-255). */
export interface RefusedCall {
  readonly ordinal: number;
  /** The name of a tool of the turn, otherwise `unknown`. */
  readonly tool: string;
  readonly code: string;
  readonly atMs: number;
}

/** What a tool call answered the turn, and when it was asked and had answered, by the clock of the run (SP-481, SP-482). */
export interface CallTime {
  readonly ordinal: number;
  readonly outcome: ToolOutcome['kind'];
  readonly startedAtMs: number;
  readonly endedAtMs: number;
}

/** What only the run of a turn knows of it, for what is told of the attempt's end. */
export interface EndedTurn {
  readonly turnCode: TurnCode;
  readonly tally: Readonly<CallTally>;
  readonly refused: readonly RefusedCall[];
  /** The calls that never ran, refused ones included. */
  readonly unrun: readonly { readonly effectKey: string }[];
  /** Absent in a turn that ended before its times were kept (SP-337). */
  readonly callTimes?: readonly CallTime[] | undefined;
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

/** The trace of an ended attempt, with a child for each of its calls (SP-481). */
export type AttemptRecord = Parameters<AgentTracing['record']>[0];

/** What makes each thing that is told of an attempt's end; nothing where there is no such attempt. */
export interface AttemptEndMakers {
  readonly report: () => Promise<AttemptEndReport | undefined>;
  readonly record: () => Promise<AttemptRecord | undefined>;
}
