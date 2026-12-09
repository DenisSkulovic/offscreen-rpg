import {
  Global,
  Injectable,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Accounts for the entry points that hold database and provider work: the Better Auth
 * handler mount, the session lookup in the guard and the readiness probe. Client disconnect and response finish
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

  /** Native hook: runs before Nest stops the HTTP server. New operations are refused from here on. */
  beforeApplicationShutdown(): void {
    this.closed = true;
  }

  /** After close no operation can be added, so one pass over the set is complete. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.pending]);
  }
}

/** One instance for the auth mount, the session guard and the readiness probe. */
@Global()
@Module({ providers: [AuthOperations], exports: [AuthOperations] })
export class AuthOperationsModule {}
