// D06 E1 shared refusal recognition for the SQL proof scenarios (D6-SQLREF). Test-only; no I/O.
// Mirrors the owning production classifier `classifyFailure` (story-execution/src/server/errors.ts) and the managed
// transaction wrapper (db/src/transaction/errors.ts): a refusal is
//   1. a genuine CustodyRefusal instance, or
//   2. a genuine DatabaseTransactionError of category `application` whose DIRECT cause is a genuine CustodyRefusal.
// No cause walking, message, name or code matching, duck typing, or unwrapping of commit-unknown. Unexpected
// infrastructure and programming errors can never satisfy a refusal assertion.
import { DatabaseTransactionError } from '@offscreen/db';
import { CustodyRefusal } from '@offscreen/story-execution/server';
import { AdmissionRefusal } from './admission.mjs';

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
 * Admission refusals are a DISTINCT class (admission.mjs::AdmissionRefusal, not the native CustodyRefusal). Same rule:
 * a genuine AdmissionRefusal, or a genuine application DatabaseTransactionError whose DIRECT cause is one. Custody
 * and admission recognition never accept each other's class; no duck typing or cause traversal.
 */
export function classifyAdmissionError(error) {
  if (error instanceof AdmissionRefusal)
    return Object.freeze({
      kind: 'admission-refusal',
      reason: error.reason,
      wrapped: false,
    });
  if (
    error instanceof DatabaseTransactionError &&
    error.category === 'application' &&
    error.cause instanceof AdmissionRefusal
  )
    return Object.freeze({
      kind: 'admission-refusal',
      reason: error.cause.reason,
      wrapped: true,
    });
  return Object.freeze({ kind: 'unexpected' });
}

/** The admission refusal reason, `resolved`, or `non-refusal:<kind>`. */
export async function admissionRefusalOf(subject) {
  try {
    await (typeof subject === 'function' ? subject() : subject);
  } catch (error) {
    const c = classifyAdmissionError(error);
    return c.kind === 'admission-refusal' ? c.reason : `non-refusal:${c.kind}`;
  }
  return 'resolved';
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

const SAFE_TOKEN = /^[a-z][a-z0-9-]{0,40}$/;
const token = (v) =>
  typeof v === 'string' && SAFE_TOKEN.test(v) ? v : 'other';

/**
 * Same acceptance predicate as `rollbackOf`, plus a finite, safe observed-outcome vocabulary for a failed
 * assertion label: `rollback`, `rollback-wrapped`, `resolved`, `refusal:<reason>`, `refusal-wrapped:<reason>`,
 * `database-error:<category>` or `unexpected`. Reasons and categories are the owning typed codes, reduced to a safe
 * token; no message, name, stack, payload or cause walking is ever reported.
 */
export async function rollbackOutcome(subject, Rollback) {
  const { kind, error } = await outcomeOf(subject);
  if (kind === 'resolved')
    return Object.freeze({ ok: false, outcome: 'resolved' });
  if (typeof Rollback !== 'function')
    return Object.freeze({ ok: false, outcome: 'unexpected' });
  if (error instanceof Rollback)
    return Object.freeze({ ok: true, outcome: 'rollback' });
  if (error instanceof DatabaseTransactionError) {
    if (error.category === 'application' && error.cause instanceof Rollback)
      return Object.freeze({ ok: true, outcome: 'rollback-wrapped' });
    return Object.freeze({
      ok: false,
      outcome: `database-error:${token(error.category)}`,
    });
  }
  if (error instanceof CustodyRefusal)
    return Object.freeze({
      ok: false,
      outcome: `refusal:${token(error.reason)}`,
    });
  return Object.freeze({ ok: false, outcome: 'unexpected' });
}
