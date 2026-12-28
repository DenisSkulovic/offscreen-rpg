import { DrizzleQueryError } from 'drizzle-orm';

/** A transition was not acknowledged or the database was busy: run again, same call (MEX-20). */
export class ModelCallUnacknowledged extends Error {
  constructor(what: string, failure?: unknown) {
    super(`model call: ${what} is not acknowledged`, {
      cause: ModelCallUnacknowledged.describeFailure(failure),
    });
    this.name = 'ModelCallUnacknowledged';
  }

  /**
   * The database's own message, code and stack (MEX-20). Never the failure itself: a statement
   * error's message lists the statement's values, and the database's detail may hold a row.
   */
  private static describeFailure(failure: unknown): Error | undefined {
    const own = failure instanceof DrizzleQueryError ? failure.cause : failure;
    if (!(own instanceof Error)) {
      return undefined;
    }
    const code: unknown = Reflect.get(own, 'code');
    const described = Object.assign(new Error(own.message), { code });
    if (own.stack !== undefined) {
      described.stack = own.stack;
    }
    return described;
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
