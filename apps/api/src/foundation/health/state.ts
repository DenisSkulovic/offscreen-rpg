/** Process-local lifecycle and readiness state for the API Foundation E1. No I/O, no timers. */

export type FoundationPhase = 'starting' | 'serving' | 'draining' | 'stopped' | 'failed';

export const READY_MAX_AGE_MS = 10_000;
export const PROBE_MIN_INTERVAL_MS = 5_000;

const RANK: Record<FoundationPhase, number> = {
  starting: 0,
  serving: 1,
  draining: 2,
  stopped: 3,
  failed: 3,
};

export type MonotonicNow = () => number;

export const defaultMonotonicNow: MonotonicNow = () => performance.now();

export class FoundationState {
  private current: FoundationPhase = 'starting';
  private everServing = false;
  private lastProbeSuccessAt: number | undefined;
  private probeFailedAfterSuccess = false;
  private lastProbeStartAt: number | undefined;

  constructor(private readonly now: MonotonicNow = defaultMonotonicNow) {}

  get phase(): FoundationPhase {
    return this.current;
  }

  /** Monotonic: only forward; failed and stopped are terminal and never replace each other. */
  transition(next: FoundationPhase): boolean {
    if (next === this.current) return false;
    if (this.current === 'stopped' || this.current === 'failed') return false;
    if (RANK[next] <= RANK[this.current]) return false;
    if (next === 'serving') this.everServing = true;
    this.current = next;
    return true;
  }

  markServing(): boolean {
    return this.transition('serving');
  }
  markDraining(): boolean {
    return this.transition('draining');
  }
  markStopped(): boolean {
    return this.transition('stopped');
  }
  markFailed(): boolean {
    return this.transition('failed');
  }

  /** True when a new probe may start (serving, at most one per interval). Caller guarantees no overlap. */
  probeDue(): boolean {
    if (this.current !== 'serving') return false;
    return this.lastProbeStartAt === undefined || this.now() - this.lastProbeStartAt >= PROBE_MIN_INTERVAL_MS;
  }

  noteProbeStarted(): void {
    this.lastProbeStartAt = this.now();
  }

  recordProbeSuccess(): void {
    if (this.current !== 'serving') return;
    this.lastProbeSuccessAt = this.now();
    this.probeFailedAfterSuccess = false;
  }

  /** Any failure invalidates readiness until a later success. */
  recordProbeFailure(): void {
    this.probeFailedAfterSuccess = true;
  }

  /** Namespace mismatch: fatal, no later success can restore readiness. */
  recordFatalMismatch(): void {
    this.recordProbeFailure();
    this.markFailed();
  }

  startup(): boolean {
    return this.everServing && this.current !== 'failed';
  }

  ready(): boolean {
    if (this.current !== 'serving' || this.lastProbeSuccessAt === undefined) return false;
    if (this.probeFailedAfterSuccess) return false;
    const age = this.now() - this.lastProbeSuccessAt;
    return age >= 0 && age <= READY_MAX_AGE_MS;
  }

  live(): boolean {
    return this.current !== 'failed' && this.current !== 'stopped';
  }
}
