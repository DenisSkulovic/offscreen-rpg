/** A transition was not acknowledged or the database was busy: run again, same call (MEX-20). */
export class ModelCallUnacknowledged extends Error {
  /**
   * The cause is what db threw for the write, which holds no value (MEX-20, DB-67), or what
   * Usage met itself: the kind of a failure (USG-257) or the lock it waited for (USG-313).
   */
  constructor(what: string, failure?: unknown) {
    super(`model call: ${what} is not acknowledged`, { cause: failure });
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
