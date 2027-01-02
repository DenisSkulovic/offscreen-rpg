import type { AttemptEndReport, AttemptRecord } from './attempt-end.types.js';

/**
 * The engine's answer about an execution. `ended`: it closed, or (for an attempt never bound) no
 * execution exists. `running`: it has not ended. `unknown`: the engine does not know the run.
 */
export type ExecutionAnswer = 'ended' | 'running' | 'unknown';

/** What starts an illustration's Workflow: the record and the image job that makes it. */
export interface IllustrationStart {
  readonly illustrationId: string;
  readonly jobId: string;
  /** Who asked for it, the key of its share of the queue (SP-467); none where the record is gone. */
  readonly actorId?: string | undefined;
}

/** An attempt and the execution it is bound to; null when it never began. */
export interface BoundExecution {
  readonly attemptId: string;
  readonly executionRef: string | null;
}

/** What the application around Story Play supplies; each app gives what it has. */
export interface StoryHost {
  /** `actorId` is who asked, the key of the attempt's share of the queue (SP-467). */
  startAttempt(attemptId: string, actorId: string): Promise<void>;
  notify(storyId: string): void | Promise<void>;
  /** Absent where illustrations are not offered. */
  readonly startIllustration?: (job: IllustrationStart) => Promise<void>;
  /** The Worker's, for recovery. A failed lookup throws. */
  readonly lookupExecution?: (
    attempt: BoundExecution,
  ) => Promise<ExecutionAnswer>;
  /** Opens one try of a model step; what it returns takes each piece as it arrives (SP-181, SP-252). */
  readonly preview?: (
    attemptId: string,
    step: number,
  ) => (text: string) => void | Promise<void>;
  /** Told of each end an attempt reaches (SP-224). */
  readonly attemptEnded?: (report: AttemptEndReport) => void | Promise<void>;
  /** Given the trace of each ended attempt (SP-481); absent where no tracer takes it. */
  readonly recordAttempt?: (record: AttemptRecord) => void;
}

/** A listener of this process, told of a changed story before the host is. */
export interface StoryListener {
  announce(storyId: string): void;
  /** Notices may have been missed. */
  announceAll(): void;
}
