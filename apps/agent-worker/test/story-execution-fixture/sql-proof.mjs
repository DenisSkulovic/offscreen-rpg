// D06 E1 SQL proof helpers (D6-SQLP). Pure and offline-testable: no database import, no driver import, no I/O.
// The SQL scenarios use these in place of a generic "transaction rejected" boolean.
//
// Positive proof: the intended callback COMPLETED and the exact, locally issued rollback sentinel propagated
// through the managed transaction error chain. A transaction that returns normally is a proof failure.
//
// Negative proof: the failure of the ONE target statement is captured (not an earlier prerequisite) and its
// PostgreSQL SQLSTATE, relation and named constraint are read from the actual driver error found by a bounded,
// cycle-safe walk down `cause` (DatabaseTransactionError -> Drizzle wrapper -> driver error). The managed wrapper
// does not expose confirmed rollback to callers, so absence of the synthetic rows is checked separately through
// the admitted database. Results carry a fixed vocabulary code only; no raw SQL, parameter or driver message.

export const PG_CHECK = '23514';
export const PG_FOREIGN_KEY = '23503';
export const PG_UNIQUE = '23505';
export const MAX_CAUSE_WALK = 8;

export const PROOF_CODES = Object.freeze([
  'proved',
  'unexpected-commit',
  'callback-not-run',
  'callback-failed',
  'before-target',
  'after-target',
  'no-target',
  'target-twice',
  'target-accepted',
  'no-sql-provenance',
  'wrong-sqlstate',
  'wrong-relation',
  'wrong-constraint',
  'rollback-not-propagated',
  'rows-persisted',
  'absence-unverifiable',
]);

/** A fresh instance per proof; identity (not name or message) is what is matched. */
export class RollbackSentinel extends Error {
  constructor() {
    super('proof rollback');
    this.name = 'RollbackSentinel';
  }
}

const result = (ok, code) => Object.freeze({ ok, code });
const fail = (code) => result(false, code);

/** Visit `error` and each `cause` link, bounded and cycle-safe. */
export function* causeChain(error, max = MAX_CAUSE_WALK) {
  const seen = new Set();
  let current = error;
  for (let i = 0; i < max; i += 1) {
    if (current === undefined || current === null) return;
    if (typeof current === 'object' || typeof current === 'function') {
      if (seen.has(current)) return;
      seen.add(current);
    }
    yield current;
    if (typeof current !== 'object' && typeof current !== 'function') return;
    current = current.cause;
  }
}

export function causeChainContains(error, target) {
  for (const link of causeChain(error)) if (link === target) return true;
  return false;
}

const SQLSTATE = /^[0-9A-Z]{5}$/;

/**
 * The driver error (the pg DatabaseError shape: five-character SQLSTATE plus a severity) in the cause chain.
 * Wrappers carry no SQLSTATE of their own, so they are skipped. Returns only the three provenance fields.
 */
export function sqlProvenance(error) {
  for (const link of causeChain(error)) {
    if (
      link !== null &&
      typeof link === 'object' &&
      typeof link.code === 'string' &&
      SQLSTATE.test(link.code) &&
      typeof link.severity === 'string'
    ) {
      return Object.freeze({
        sqlstate: link.code,
        relation: typeof link.table === 'string' ? link.table : null,
        constraint:
          typeof link.constraint === 'string' ? link.constraint : null,
      });
    }
  }
  return null;
}

/** Positive proof. `fn(tx)` must complete; the transaction is then rolled back by our sentinel. */
export async function proveAccepted(database, policy, fn) {
  const sentinel = new RollbackSentinel();
  let entered = false;
  let completed = false;
  try {
    await database.transaction(policy, async (tx) => {
      entered = true;
      await fn(tx);
      completed = true;
      throw sentinel;
    });
  } catch (error) {
    if (!entered) return fail('callback-not-run');
    if (!completed) return fail('callback-failed');
    return causeChainContains(error, sentinel)
      ? result(true, 'proved')
      : fail('rollback-not-propagated');
  }
  return fail('unexpected-commit');
}

/**
 * Negative proof. `fn(tx, target)` runs prerequisites with `tx` directly and issues the one intended statement
 * as `await target(() => tx.execute(...))`. A prerequisite failure is never counted as the target's failure.
 * `expected` = { sqlstate, relation, constraint }. `absent` (optional) is `async () => boolean` run after
 * rollback through the admitted database.
 */
export async function proveRefused(database, policy, expected, fn, absent) {
  const sentinel = new RollbackSentinel();
  let entered = false;
  let targets = 0;
  let targetError;
  let targetAccepted = false;
  const target = async (statement) => {
    targets += 1;
    if (targets > 1) throw new Error('proof target issued twice');
    try {
      await statement();
      targetAccepted = true;
    } catch (error) {
      targetError = error;
    }
    throw sentinel;
  };
  let outcome;
  try {
    await database.transaction(policy, async (tx) => {
      entered = true;
      await fn(tx, target);
      throw sentinel;
    });
    return fail('unexpected-commit');
  } catch (error) {
    outcome = error;
  }
  if (!entered) return fail('callback-not-run');
  if (targets > 1) return fail('target-twice');
  if (targets === 0) {
    return causeChainContains(outcome, sentinel)
      ? fail('no-target')
      : fail('before-target');
  }
  if (!causeChainContains(outcome, sentinel))
    return fail('rollback-not-propagated');
  if (targetAccepted) return fail('target-accepted');
  const found = sqlProvenance(targetError);
  if (found === null) return fail('no-sql-provenance');
  if (found.sqlstate !== expected.sqlstate) return fail('wrong-sqlstate');
  if (found.relation !== expected.relation) return fail('wrong-relation');
  if (found.constraint !== expected.constraint) return fail('wrong-constraint');
  if (absent !== undefined) {
    let gone;
    try {
      gone = await absent();
    } catch {
      return fail('absence-unverifiable');
    }
    if (gone !== true) return fail('rows-persisted');
  }
  return result(true, 'proved');
}

/**
 * Application refusal raised by managed outbox code outside any transaction: a plain Error with exactly this
 * message. Driver errors, managed transaction errors (any `category`), SQLSTATE carriers and other messages
 * do not count.
 */
export async function expectApplicationRefusal(fn, message) {
  try {
    await fn();
  } catch (error) {
    return (
      error instanceof Error &&
      Object.getPrototypeOf(error) === Error.prototype &&
      error.message === message &&
      !('code' in error) &&
      !('category' in error) &&
      sqlProvenance(error) === null
    );
  }
  return false;
}

/** The exact source refusals the outbox scenario relies on (packages/platform/outbox/src/managed-relay.ts). */
export const OUTBOX_REFUSALS = Object.freeze({
  notice: 'Managed outbox notice mismatch',
  delay: 'Managed outbox delay out of range',
});

const NAME = /^[a-z][a-z0-9_]*$/;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * One row per negative discriminator. `constraint` is the constraint the PostgreSQL error must name.
 * `coViolates` lists constraints the row cannot avoid violating at the same time (the single field under test is
 * shared); PostgreSQL evaluates a relation's CHECK constraints in name order and the CHECK before foreign-key
 * triggers, so the expected constraint is the first evaluated one. `control` names the matching valid control.
 */
export const CONSTRAINT_PROOFS = Object.freeze(
  [
    [
      'bound-zero',
      'story_execution',
      'story_execution_bound_requires',
      'bound',
      ['story_execution_zero_positive_parked'],
    ],
    [
      'bound-no-positive-candidate',
      'story_execution',
      'story_execution_bound_requires',
      'bound',
    ],
    [
      'bound-candidate-mismatch',
      'story_execution',
      'story_execution_bound_requires',
      'bound',
    ],
    [
      'bind-quad-lone-bound-at',
      'story_execution',
      'story_execution_bind_quad',
      'dispatching',
    ],
    [
      'bound-missing-bound-at',
      'story_execution',
      'story_execution_bind_quad',
      'bound',
      ['story_execution_bound_requires'],
    ],
    [
      'native-nil-namespace',
      'story_execution',
      'story_execution_native_ids',
      'dispatching',
    ],
    [
      'native-nil-run',
      'story_execution',
      'story_execution_native_ids',
      'bound',
    ],
    [
      'local-v7-operation',
      'story_execution',
      'story_execution_local_ids',
      'dispatching',
    ],
    [
      'local-nil-mission',
      'story_execution',
      'story_execution_local_ids',
      'dispatching',
    ],
    [
      'local-v7-reservation',
      'story_execution',
      'story_execution_local_ids',
      'bound',
    ],
    [
      'unknown-phase',
      'story_execution',
      'story_execution_phase',
      'dispatching',
      ['story_execution_phase_binding', 'story_execution_reason_phase'],
    ],
    [
      'parked-no-reason',
      'story_execution',
      'story_execution_reason_phase',
      'parked',
    ],
    [
      'bound-dispatching',
      'story_execution',
      'story_execution_phase_binding',
      'bound',
    ],
    [
      'uppercase-digest',
      'story_execution',
      'story_execution_digests',
      'dispatching',
    ],
    [
      'oversized-capture',
      'story_execution',
      'story_execution_byte_bounds',
      'dispatching',
    ],
    [
      'wrong-start-horizon',
      'story_execution',
      'story_execution_horizons',
      'dispatching',
    ],
    [
      'zero-count-sticky-positive',
      'story_execution',
      'story_execution_zero_positive_parked',
      'parked-unreserved',
    ],
    [
      'half-prepare-pair',
      'story_execution',
      'story_execution_prepare_pair',
      'dispatching',
    ],
    [
      'duplicate-mission',
      'story_execution',
      'story_execution_mission_uq',
      'distinct-mission',
      [],
      PG_UNIQUE,
    ],
    [
      'delivery-cross-run',
      'story_execution_delivery',
      'story_execution_delivery_scope_fk',
      'delivery',
      [],
      PG_FOREIGN_KEY,
    ],
    [
      'delivery-cross-mission',
      'story_execution_delivery',
      'story_execution_delivery_scope_fk',
      'delivery',
      [],
      PG_FOREIGN_KEY,
    ],
    [
      'delivery-nil-run',
      'story_execution_delivery',
      'story_execution_delivery_run_id',
      'delivery',
      ['story_execution_delivery_scope_fk'],
    ],
    [
      'delivery-unknown-status',
      'story_execution_delivery',
      'story_execution_delivery_status',
      'delivery',
    ],
    [
      'delivery-half-body-pair',
      'story_execution_delivery',
      'story_execution_delivery_body_pair',
      'delivery',
    ],
    [
      'fixture-half-evidence-pair',
      'fixture_operation',
      'fixture_operation_evidence_pair_ck',
      'fixture-running',
    ],
    [
      'fixture-admitted-with-evidence',
      'fixture_operation',
      'fixture_operation_evidence_phase_ck',
      'fixture-admitted',
    ],
    [
      'fixture-held-without-evidence',
      'fixture_operation',
      'fixture_operation_evidence_phase_ck',
      'fixture-running',
    ],
    [
      'fixture-published-no-publication',
      'fixture_operation',
      'fixture_operation_publication_pair_ck',
      'fixture-published',
    ],
    [
      'outbox-delivered-with-lease',
      'outbox',
      'outbox_delivered_shape',
      'outbox-delivered',
    ],
  ].map(
    ([
      id,
      relation,
      constraint,
      control,
      coViolates = [],
      sqlstate = PG_CHECK,
    ]) =>
      Object.freeze({
        id,
        sqlstate,
        relation,
        constraint,
        control,
        coViolates: Object.freeze([...coViolates]),
      }),
  ),
);

/** Static self-check of the declaration table; returns a list of problems (empty when sound). */
export function declarationProblems(proofs = CONSTRAINT_PROOFS) {
  const problems = [];
  const ids = new Set();
  for (const p of proofs) {
    if (!ID.test(p.id) || ids.has(p.id)) problems.push(`id:${p.id}`);
    ids.add(p.id);
    for (const n of [p.relation, p.constraint, ...p.coViolates])
      if (!NAME.test(n)) problems.push(`name:${p.id}`);
    if (![PG_CHECK, PG_FOREIGN_KEY, PG_UNIQUE].includes(p.sqlstate))
      problems.push(`sqlstate:${p.id}`);
    if (p.coViolates.includes(p.constraint)) problems.push(`self:${p.id}`);
    // CHECK constraints are evaluated in name order, foreign keys after all of them: the expected CHECK
    // must sort before every co-violated CHECK.
    if (p.sqlstate === PG_CHECK)
      for (const other of p.coViolates)
        if (!/_fk$/.test(other) && !(p.constraint < other))
          problems.push(`order:${p.id}`);
  }
  return problems;
}
