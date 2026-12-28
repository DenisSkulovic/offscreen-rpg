import { Injectable, ServiceUnavailableException } from '@nestjs/common';

/**
 * Accounts for the entry points that hold database and provider work: the Better Auth
 * handler mount, the session lookup in the guard, the readiness probe and Stripe's events. Client disconnect and response finish
 * do not prove that work ended, so shutdown waits for these promises before the database closes.
 * Deliberately not a framework: a set of pending promises and a closed flag.
 */
@Injectable()
export class AuthOperations {
  private readonly pending = new Set<Promise<unknown>>();
  private closed = false;

  run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.closed) {
      throw new ServiceUnavailableException('Shutting down');
    }
    const promise = Promise.resolve().then(operation);
    this.pending.add(promise);
    const forget = () => void this.pending.delete(promise);
    promise.then(forget, forget);
    return promise;
  }

  /**
   * Work that an admitted request leaves behind once it is answered. Never refused, also during a
   * stop: Nest closes the server, and so every response that will ever finish has finished, before
   * `settled` is asked. What a client that left early would have started, the repair sweep does.
   */
  follow(work: Promise<unknown>): void {
    this.pending.add(work);
    const forget = () => void this.pending.delete(work);
    work.then(forget, forget);
  }

  /** Native hook: runs before Nest stops the HTTP server. New operations are refused from here on. */
  beforeApplicationShutdown(): void {
    this.closed = true;
  }

  /** Asked once nothing more can be run or followed, so one pass over the set is complete. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }
}
