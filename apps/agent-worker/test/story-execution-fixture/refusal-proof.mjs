// D06 E1 shared refusal recognition for the SQL proof scenarios (D6-SQLREF). Test-only; no I/O.
// Mirrors the owning production classifier `classifyFailure` (story-execution/src/server/errors.ts) and the managed
// transaction wrapper (db/src/transaction/errors.ts): a refusal is
//   1. a genuine CustodyRefusal instance, or
//   2. a genuine DatabaseTransactionError of category `application` whose DIRECT cause is a genuine CustodyRefusal.
// No cause walking, message, name or code matching, duck typing, or unwrapping of commit-unknown. Unexpected
// infrastructure and programming errors can never satisfy a refusal assertion.
import { DatabaseTransactionError } from '@offscreen/db';
import { CustodyRefusal } from '@offscreen/story-execution/server';

/** Classify one thrown value. Pure and synchronous. */
export function classifyError(error) {
  if (error instanceof CustodyRefusal)
    return Object.freeze({
      kind: 'refusal',
      reason: error.reason,
      wrapped: false,
    });
  if (error instanceof DatabaseTransactionError) {
    if (
      error.category === 'application' &&
      error.cause instanceof CustodyRefusal
    )
      return Object.freeze({
        kind: 'refusal',
        reason: error.cause.reason,
        wrapped: true,
      });
    if (error.category === 'commit-unknown')
      return Object.freeze({ kind: 'commit-unknown' });
  }
  return Object.freeze({ kind: 'unexpected' });
}

/**
 * Run `subject` (a function, a promise or a value) and report how it ended. A synchronous throw, an asynchronous
 * rejection and a resolved value are all handled; the caught value is returned for further exact inspection.
 */
export async function outcomeOf(subject) {
  try {
    await (typeof subject === 'function' ? subject() : subject);
  } catch (error) {
    return Object.freeze({ ...classifyError(error), error });
  }
  return Object.freeze({ kind: 'resolved' });
}

/** The refusal reason, `resolved`, or `non-refusal:<kind>` (a fixed vocabulary, never an error message). */
export async function refusalOf(subject) {
  const outcome = await outcomeOf(subject);
  if (outcome.kind === 'refusal') return outcome.reason;
  if (outcome.kind === 'resolved') return 'resolved';
  return `non-refusal:${outcome.kind}`;
}

/** True only for a genuine refusal with any known reason. */
export function isRefusal(reason) {
  return (
    typeof reason === 'string' &&
    reason !== 'resolved' &&
    !reason.startsWith('non-refusal:')
  );
}

/** True only for a genuine DatabaseTransactionError of category commit-unknown. */
export async function commitUnknown(subject) {
  return (await outcomeOf(subject)).kind === 'commit-unknown';
}

/**
 * True only for the actual rollback sentinel class, thrown directly or as the DIRECT cause of a genuine application
 * DatabaseTransactionError (the managed wrapper's shape for a callback that threw).
 */
export async function rollbackOf(subject, Rollback) {
  const { kind, error } = await outcomeOf(subject);
  if (kind === 'resolved' || typeof Rollback !== 'function') return false;
  if (error instanceof Rollback) return true;
  return (
    error instanceof DatabaseTransactionError &&
    error.category === 'application' &&
    error.cause instanceof Rollback
  );
}
