import { DrizzleQueryError } from 'drizzle-orm';

/** A transition was not acknowledged or the database was busy: run again, same call (MEX-20). */
export class ModelCallUnacknowledged extends Error {
  /**
   * The cause is the database's own error of the write, from which db has taken every value
   * (MEX-20, DB-67); never Drizzle's wrapper around it.
   */
  constructor(what: string, failure?: unknown) {
    super(`model call: ${what} is not acknowledged`, {
      cause: failure instanceof DrizzleQueryError ? failure.cause : failure,
    });
    this.name = 'ModelCallUnacknowledged';
  }
}

/** The input text could not be stored because the scope is erased; the call is cancelled. */
export class ScopeErased extends Error {
  constructor(scopeId: string) {
    super(`scope ${scopeId} is erased`);
    this.name = 'ScopeErased';
  }
}

/** A call named another text scope than the one its operation is bound to (MEX-3). */
export class ScopeMismatch extends Error {
  constructor(operationId: string) {
    super(`operation ${operationId} has model calls in another scope`);
    this.name = 'ScopeMismatch';
  }
}
