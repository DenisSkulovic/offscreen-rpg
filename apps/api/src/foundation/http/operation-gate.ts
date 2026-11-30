import type { FoundationState } from '../health/state.js';

export type OperationKind = 'submit' | 'read';

export const OPERATION_LIMITS: Readonly<Record<OperationKind, number>> = { submit: 2, read: 6 };

export type Refusal = Readonly<{ ok: false; status: 429 | 503; code: 'admission-busy' | 'not-ready' }>;

export const REFUSAL_NOT_READY: Refusal = Object.freeze({ ok: false, status: 503, code: 'not-ready' });
export const REFUSAL_BUSY: Refusal = Object.freeze({ ok: false, status: 429, code: 'admission-busy' });

export interface OperationPermit {
  readonly kind: OperationKind | 'probe';
  /** Register an actual native promise. It is tracked even after local timeout or abort. */
  track<T>(promise: Promise<T>): Promise<T>;
  /** Register the admitted chain; permit releases once after it and every tracked promise settle. */
  settleWith(chain: Promise<unknown>): void;
  /** Scope abort grace expired: mark failed/unready, stop admission, trigger shutdown. Permit is retained. */
  reportStuck(): void;
  readonly released: boolean;
}

export type AcquireResult = Readonly<{ ok: true; permit: OperationPermit }> | Refusal;

export class OperationGate {
  private readonly counts: Record<OperationKind, number> = { submit: 0, read: 0 };
  private probes = 0;
  private idleWaiters: Array<() => void> = [];
  private shutdownRequested = false;

  constructor(
    private readonly state: FoundationState,
    private readonly onShutdown: () => void,
  ) {}

  /** No queue: serving + fresh ready, otherwise a static refusal. */
  tryAcquire(kind: OperationKind): AcquireResult {
    if (!this.state.ready()) return REFUSAL_NOT_READY;
    if (this.counts[kind] >= OPERATION_LIMITS[kind]) return REFUSAL_BUSY;
    this.counts[kind] += 1;
    return { ok: true, permit: this.makePermit(kind) };
  }

  /** Readiness probe custody, outside request counts. Allowed while serving only, never overlapping. */
  tryAcquireProbe(): OperationPermit | undefined {
    if (this.state.phase !== 'serving' || this.probes > 0) return undefined;
    this.probes += 1;
    return this.makePermit('probe');
  }

  active(): { submit: number; read: number; probe: number } {
    return { submit: this.counts.submit, read: this.counts.read, probe: this.probes };
  }

  /** Resolves when every request chain, probe and tracked promise has actually settled. */
  whenIdle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private isIdle(): boolean {
    return this.counts.submit === 0 && this.counts.read === 0 && this.probes === 0;
  }

  private stuck(): void {
    this.state.markFailed();
    if (this.shutdownRequested) return;
    this.shutdownRequested = true;
    this.onShutdown();
  }

  private release(kind: OperationKind | 'probe'): void {
    if (kind === 'probe') this.probes -= 1;
    else this.counts[kind] -= 1;
    if (this.isIdle()) {
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
    }
  }

  private makePermit(kind: OperationKind | 'probe'): OperationPermit {
    let pending = 0;
    let chainSettled = false;
    let chainAttached = false;
    let released = false;
    const maybeRelease = () => {
      if (released || !chainSettled || pending > 0) return;
      released = true;
      this.release(kind);
    };
    const gate = this;
    return {
      kind,
      get released() {
        return released;
      },
      track<T>(promise: Promise<T>): Promise<T> {
        if (released) throw new Error('permit already released');
        pending += 1;
        const done = () => {
          pending -= 1;
          maybeRelease();
        };
        promise.then(done, done);
        return promise;
      },
      settleWith(chain: Promise<unknown>): void {
        if (chainAttached) throw new Error('chain already attached');
        chainAttached = true;
        const done = () => {
          chainSettled = true;
          maybeRelease();
        };
        chain.then(done, done);
      },
      reportStuck(): void {
        gate.stuck();
      },
    };
  }
}
