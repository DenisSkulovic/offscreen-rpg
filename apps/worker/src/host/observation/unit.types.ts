// A unit of work and the source it came from, as the Worker records them. Identifiers only,
// never content.
import type { Context } from '@opentelemetry/api';

/** The subscription units are claimed from. */
export interface SourceIdentity {
  readonly role: string;
  /** The transport, as OpenTelemetry's `messaging.system`, for example `temporal`. */
  readonly system: string;
  /** For example a task queue. */
  readonly source: string;
}

/** What a source answers about itself at each metric export. */
export interface SourceProbe extends SourceIdentity {
  /** Units it may run at once. */
  readonly limit: number;
  readonly state: () => string;
  /** Rejects or answers false while its transport does not serve. */
  readonly connected: () => Promise<boolean>;
}

/** Where a unit came from and what it is. */
export interface UnitIdentity extends SourceIdentity {
  readonly unitKind: string;
  readonly unitId: string;
  readonly attempt: number;
}

/** A failed unit is retried by its transport or ends in its terminal failed state. */
export type UnitOutcome =
  'completed' | 'cancelled' | 'deferred' | 'retried' | 'dead_lettered';

export interface UnitEnd {
  readonly outcome: Exclude<UnitOutcome, 'completed'>;
  /** Stopped because the process was draining. */
  readonly drainStopped: boolean;
}

export interface Unit<T> {
  readonly identity: UnitIdentity;
  /** The trace the unit carries, or the root context for a new trace. */
  readonly parent: Context;
  /** How long it waited before starting, where the transport says. */
  readonly waitedMs?: number | undefined;
  readonly run: () => Promise<T>;
  readonly classify: (error: unknown) => UnitEnd;
}

/** The start or the end of one unit, as the Worker records it (WRK-37). */
export interface UnitRecord {
  readonly event: 'started' | 'completed' | 'cancelled' | 'deferred' | 'failed';
  /** The unit kind. */
  readonly activity: string;
  readonly durationMs?: number;
}

/** The instrumentation scope of the Worker's own spans and metrics. */
export const WORKER_SCOPE = 'offscreen.worker';

/** Seconds, from a quick unit to a long generation; the SDK's default buckets start at 5 s. */
export const DURATION_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300,
  600,
];
