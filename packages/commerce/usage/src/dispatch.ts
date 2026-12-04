import { createHash, randomUUID } from 'node:crypto';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  checkRevisionVector,
  firstFailingRule,
  mandatoryRuleGap,
  requiredScopes,
  resolveSnapshot,
  scopeId,
  selectorMatches,
  type RuleProjectionFacts,
  type ScopeRef,
  type ScopeRules,
} from './budgets.js';
import {
  findAccount,
  findLane,
  findOperationById,
  isAfter,
  laneEligible,
  latestPolicy,
  lockFinance,
  projectRule,
  sampleNow,
  type AttemptRow,
  type Db,
  type OperationRow,
  type Tx,
} from './db/queries.js';
import { usageAttempt } from './db/tables.js';
import {
  currentAdmissionSchema,
  type DenyReason,
  type TrustedContext,
} from './operations.js';
import {
  admissionSchema,
  attemptBindingSchema,
  canonicalDigest,
  policyRulesSchema,
  quoteSchema,
  scopeRevisionSchema,
  type Admission,
  type AttemptBinding,
  type MoneyRule,
  type Quote,
  type ScopeRevision,
} from './schemas.js';

/*
 * T2: fresh acknowledged authorization, and the one-use private permit.
 *
 * This module is package-local; the public root never re-exports it. A permit is
 * an opaque object registered in a module-private WeakMap. Possession of any
 * other object (clone, spread, forged prototype instance, structured copy) is
 * worthless because only registered identity is accepted, and a registered
 * identity is deleted before it is inspected. Nothing here sends: the trusted
 * transport boundary calls `consumePermit` and then, synchronously and without
 * await, performs its single synthetic send.
 */

/* ---------- Opaque permit ---------- */

/**
 * Nominal opaque type. The constructor is private to the type system and the
 * runtime accepts only identities registered by a vault, so `new` from JavaScript
 * yields an unregistered, unusable object.
 */
export class DispatchPermit {
  readonly #brand = true;
  private constructor() {
    void this.#brand;
  }
  /** Used only by the vault in this module. */
  static create(): DispatchPermit {
    const permit = new DispatchPermit();
    Object.freeze(permit);
    return permit;
  }
}

interface PermitRecord {
  readonly attemptId: string;
  readonly operationId: string;
  readonly laneId: string;
  readonly bindingDigest: string;
  readonly bytesDigest: string;
  readonly deadlineMs: bigint;
  readonly processIdentity: string;
}

export interface PermitGrant {
  readonly attemptId: string;
  readonly operationId: string;
  readonly laneId: string;
  readonly bindingDigest: string;
  readonly bytesDigest: string;
  /** Monotonic millisecond reading taken before the database call, floored. */
  readonly startMs: bigint;
  /** Database-measured remaining validity at the transition, floored. */
  readonly validityMs: bigint;
}

export type ConsumeDenial =
  | 'unknown_permit'
  | 'foreign_process'
  | 'aborted'
  | 'expired'
  | 'invalid_binding'
  | 'binding_mismatch'
  | 'wire_mismatch';

export type ConsumeResult =
  | {
      readonly status: 'consumed';
      readonly attemptId: string;
      readonly operationId: string;
      readonly bytesDigest: string;
    }
  | { readonly status: 'denied'; readonly reason: ConsumeDenial };

export interface PermitVault {
  /** Monotonic, clamped, floored milliseconds. */
  nowMs(): bigint;
  /** Registers and returns a permit, or undefined if its window already closed. */
  mint(grant: PermitGrant): DispatchPermit | undefined;
  consume(
    permit: unknown,
    binding: unknown,
    signal: AbortSignal,
    wire?: Uint8Array,
  ): ConsumeResult;
}

/**
 * The only constructor of permit state. The production vault is private to this
 * module; tests build isolated vaults with a synthetic clock, whose permits the
 * production vault rejects as unknown.
 */
export function createPermitVault(
  readNanos: () => bigint,
  processIdentity: () => string,
): PermitVault {
  const records = new WeakMap<object, PermitRecord>();
  let last = 0n;
  const nowMs = (): bigint => {
    const reading = readNanos();
    // Never let a regressing clock extend a permit.
    if (reading > last) last = reading;
    return last / 1_000_000n;
  };
  return {
    nowMs,
    mint(grant) {
      const deadlineMs = grant.startMs + grant.validityMs;
      if (grant.validityMs <= 0n || nowMs() >= deadlineMs) return undefined;
      const permit = DispatchPermit.create();
      records.set(permit, {
        attemptId: grant.attemptId,
        operationId: grant.operationId,
        laneId: grant.laneId,
        bindingDigest: grant.bindingDigest,
        bytesDigest: grant.bytesDigest,
        deadlineMs,
        processIdentity: processIdentity(),
      });
      return permit;
    },
    consume(permit, binding, signal, wire) {
      if (typeof permit !== 'object' || permit === null) {
        return { status: 'denied', reason: 'unknown_permit' };
      }
      const record = records.get(permit);
      // Invalidate before any inspection: every attempt spends the identity.
      records.delete(permit);
      if (record === undefined) {
        return { status: 'denied', reason: 'unknown_permit' };
      }
      if (record.processIdentity !== processIdentity()) {
        return { status: 'denied', reason: 'foreign_process' };
      }
      if (signal.aborted) return { status: 'denied', reason: 'aborted' };
      if (nowMs() >= record.deadlineMs) {
        return { status: 'denied', reason: 'expired' };
      }
      const parsed = attemptBindingSchema.safeParse(binding);
      if (!parsed.success) {
        return { status: 'denied', reason: 'invalid_binding' };
      }
      // Synchronous rehash of the complete binding, including the bytes digest.
      if (canonicalDigest(parsed.data) !== record.bindingDigest) {
        return { status: 'denied', reason: 'binding_mismatch' };
      }
      if (wire !== undefined && !wireMatches(wire, record.bytesDigest)) {
        return { status: 'denied', reason: 'wire_mismatch' };
      }
      return {
        status: 'consumed',
        attemptId: record.attemptId,
        operationId: record.operationId,
        bytesDigest: record.bytesDigest,
      };
    },
  };
}

function wireMatches(wire: Uint8Array, digest: string): boolean {
  return createHash('sha256').update(wire).digest('hex') === digest;
}

const PROCESS_NONCE = randomUUID();
const productionVault = createPermitVault(
  () => process.hrtime.bigint(),
  () => `${process.pid}:${PROCESS_NONCE}`,
);

/**
 * Trusted final boundary. Synchronous by design: the caller must perform its one
 * synthetic send immediately and without awaiting, retrying or redirecting.
 */
export function consumePermit(
  permit: DispatchPermit,
  exactBinding: AttemptBinding,
  signal: AbortSignal,
  wire?: Uint8Array,
): ConsumeResult {
  return productionVault.consume(permit, exactBinding, signal, wire);
}

/* ---------- Authorization (T2) ---------- */

export type DispatchDenyReason =
  | DenyReason
  | 'attempt_missing'
  | 'not_reserved'
  | 'aborted'
  | 'permit_window_closed';

export type AuthorizeResult =
  | {
      readonly status: 'authorized';
      readonly permit: DispatchPermit;
      readonly attemptId: string;
      readonly operationId: string;
    }
  /** Durably committed but no permit could be returned; never release or remint. */
  | {
      readonly status: 'committedNoPermit';
      readonly attemptId: string;
      readonly reason: 'expired' | 'aborted';
    }
  | { readonly status: 'denied'; readonly reason: DispatchDenyReason }
  | { readonly status: 'conflict' }
  /** COMMIT outcome unknown: never retry and never mint. */
  | { readonly status: 'commitUnknown' };

interface Committed {
  readonly status: 'committed';
  readonly attemptId: string;
  readonly operationId: string;
  readonly laneId: string;
  readonly validityMs: bigint;
  readonly bytesDigest: string;
}

/** Thrown inside the transaction body to roll back with a typed outcome. */
class Abort extends Error {
  constructor(readonly outcome: AuthorizeResult) {
    super('dispatch transition refused');
    this.name = 'Abort';
  }
}

const refuse = (reason: DispatchDenyReason): Abort =>
  new Abort({ status: 'denied', reason });

const hasDatabaseCode = (error: unknown): boolean => {
  for (let layer: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof layer !== 'object' || layer === null) return false;
    const record = layer as { code?: unknown; cause?: unknown };
    if (typeof record.code === 'string') return true;
    layer = record.cause;
  }
  return false;
};

/** A rejection after the body finished is an unknown commit; before, a safe denial. */
async function runTransition(
  db: Db,
  work: (tx: Tx) => Promise<Committed>,
): Promise<Committed | AuthorizeResult> {
  let finished = false;
  try {
    return await db.transaction(async (tx) => {
      const value = await work(tx);
      finished = true;
      return value;
    });
  } catch (error) {
    if (error instanceof Abort) return error.outcome;
    if (finished) return { status: 'commitUnknown' };
    if (hasDatabaseCode(error)) {
      return { status: 'denied', reason: 'transaction_failed' };
    }
    throw error;
  }
}

const sameDigest = (a: unknown, b: unknown): boolean =>
  canonicalDigest(a) === canonicalDigest(b);

const VILNIUS = sql`'Europe/Vilnius'`;
const PERMIT_CEILING_SECONDS = 5;

/** The immutable admission rebuilt from its stored row, accepted only on digest match. */
function admissionOf(row: OperationRow): Admission | undefined {
  const owner = z
    .strictObject({ executionInvocationId: z.uuid() })
    .safeParse(row.executionBinding);
  const vector = z
    .array(scopeRevisionSchema)
    .max(100)
    .safeParse(row.scopeRevisions);
  if (!owner.success || !vector.success) return undefined;
  const parsed = admissionSchema.safeParse({
    version: 1,
    taskNamespace: row.taskNamespace,
    taskId: row.taskId,
    accountId: row.accountId,
    laneId: row.laneId,
    actorId: row.actorId,
    beneficiaryUserId: row.beneficiaryUserId,
    purpose: row.purpose,
    storyId: row.storyId,
    capability: row.capability,
    routeId: row.routeId,
    routeVersion: row.routeVersion,
    providerId: row.providerId,
    modelId: row.modelId,
    priceDigest: row.priceDigest,
    scopeRevisions: vector.data,
    executionInvocationId: owner.data.executionInvocationId,
    capMicrousd: row.capMicrousd.toString(),
    maxPhysicalDispatches: row.maxPhysicalDispatches,
    expiresAt: new Date(row.expiresAt).toISOString(),
  });
  if (!parsed.success) return undefined;
  return canonicalDigest(parsed.data) === row.admissionDigest
    ? parsed.data
    : undefined;
}

const sortVector = (vector: readonly ScopeRevision[]): ScopeRevision[] =>
  [...vector].sort((a, b) =>
    scopeId({ kind: a.scopeKind, key: a.scopeKey }) <
    scopeId({ kind: b.scopeKind, key: b.scopeKey })
      ? -1
      : 1,
  );

/** Fresh authority under the locks; returns its validity bound or a refusal. */
async function freshAuthority(
  tx: Tx,
  context: TrustedContext,
  admission: Admission,
  binding: AttemptBinding,
  now: string,
): Promise<{ readonly validUntil: string } | { readonly refusal: DenyReason }> {
  const answer = await context.checkCurrentAdmission(tx, admission, binding);
  if (!answer.ok) return { refusal: 'authority_refused' };
  const parsed = currentAdmissionSchema.safeParse(answer.current);
  if (!parsed.success) return { refusal: 'authority_refused' };
  const current = parsed.data;
  const fields = [
    'accountId',
    'actorId',
    'beneficiaryUserId',
    'purpose',
    'storyId',
    'capability',
    'routeId',
    'routeVersion',
    'providerId',
    'modelId',
    'priceDigest',
  ] as const;
  if (
    fields.some((field) => current[field] !== admission[field]) ||
    !sameDigest(
      sortVector(current.scopeRevisions),
      sortVector(admission.scopeRevisions),
    )
  ) {
    return { refusal: 'authority_drift' };
  }
  if (
    !(await isAfter(tx, current.validUntil, now)) ||
    Date.parse(current.validUntil) < Date.parse(admission.expiresAt)
  ) {
    return { refusal: 'authority_expired' };
  }
  return { validUntil: current.validUntil };
}

/** End of the fixed window that currently contains `now`; rolling and lifetime have none. */
function windowEnd(window: MoneyRule['window'], now: string): SQL | undefined {
  switch (window.kind) {
    case 'lifetime':
    case 'rolling':
      return undefined;
    case 'local_day':
      return sql`((date_trunc('day', ${now}::timestamptz at time zone ${VILNIUS}) + interval '1 day') at time zone ${VILNIUS})`;
    case 'anchored_duration': {
      const duration = sql`${window.durationSeconds}::numeric`;
      const index = sql`floor((extract(epoch from ${now}::timestamptz) - extract(epoch from ${window.anchor}::timestamptz)) / ${duration})`;
      return sql`(${window.anchor}::timestamptz + ((${index} + 1) * ${duration})::float8 * interval '1 second')`;
    }
  }
}

/**
 * Current policy snapshot and independent per-rule headroom, as at reserve (the
 * operation's own hold is already in H, so nothing further is needed). Also
 * collects the ends of every applicable fixed window for the permit expiry.
 */
async function currentRules(
  tx: Tx,
  admission: Admission,
  now: string,
): Promise<{ readonly refusal: DenyReason } | { readonly ends: SQL[] }> {
  const required = requiredScopes(admission);
  const vectorRefusal = checkRevisionVector(admission.scopeRevisions, required);
  if (vectorRefusal !== undefined) return { refusal: vectorRefusal };
  const stored = new Map<string, readonly MoneyRule[] | undefined>();
  for (const scope of required) {
    const row = await latestPolicy(tx, scope);
    if (row === undefined) {
      stored.set(scopeId(scope), undefined);
      continue;
    }
    const entry = admission.scopeRevisions.find(
      (item) => item.scopeKind === scope.kind && item.scopeKey === scope.key,
    );
    if (
      entry === undefined ||
      entry.revision !== row.revision.toString() ||
      entry.digest !== row.digest
    ) {
      return { refusal: 'policy_drift' };
    }
    const rules = policyRulesSchema.safeParse(row.rules);
    if (!rules.success) return { refusal: 'policy_drift' };
    stored.set(scopeId(scope), rules.data);
  }
  const snapshot: ScopeRules = stored;
  const refusal = resolveSnapshot(required, snapshot);
  if (refusal !== undefined) return { refusal };
  for (const scope of required) {
    if (mandatoryRuleGap(scope.kind, stored.get(scopeId(scope)) ?? [])) {
      return { refusal: 'mandatory_rule_missing' };
    }
  }
  const projections: RuleProjectionFacts[] = [];
  const ends: SQL[] = [];
  for (const scope of required as ScopeRef[]) {
    for (const rule of stored.get(scopeId(scope)) ?? []) {
      if (!selectorMatches(rule.selector, admission)) continue;
      const projection = await projectRule(tx, rule, scope, now);
      projections.push({
        scope,
        key: rule.key,
        limitMicrousd: BigInt(rule.limitMicrousd),
        settledInWindow: projection.settledInWindow,
        held: projection.held,
      });
      const end = windowEnd(rule.window, now);
      if (end !== undefined) ends.push(end);
    }
  }
  return firstFailingRule(projections, 0n) === undefined
    ? { ends }
    : { refusal: 'rule_headroom' };
}

/** Exact binding against the stored attempt, its stored quote and the lane. */
function bindingRefusal(
  binding: AttemptBinding,
  attempt: AttemptRow,
  operation: OperationRow,
  admission: Admission,
  lane: { readonly issuer: string; readonly billingNamespace: string },
  quote: Quote,
): DenyReason | undefined {
  const quoteDigest = canonicalDigest(quote);
  if (
    quoteDigest !== attempt.quoteDigest ||
    quote.wireDigest !== attempt.wireDigest ||
    BigInt(quote.boundMicrousd) !== attempt.reservedMicrousd ||
    binding.quoteDigest !== quoteDigest ||
    binding.operationId !== operation.id ||
    attempt.operationId !== operation.id ||
    binding.taskNamespace !== operation.taskNamespace ||
    binding.taskId !== operation.taskId ||
    binding.logicalAttemptId !== attempt.logicalAttemptId ||
    binding.physicalDispatchKey !== attempt.physicalDispatchKey ||
    binding.routeId !== operation.routeId ||
    binding.routeVersion !== operation.routeVersion ||
    binding.priceDigest !== operation.priceDigest ||
    binding.issuer !== lane.issuer ||
    binding.billingNamespace !== lane.billingNamespace ||
    binding.execution.executionInvocationId !==
      admission.executionInvocationId ||
    !sameDigest(binding.execution, attempt.executionBinding) ||
    !sameDigest(binding.execution, quote.executionBinding)
  ) {
    return 'binding_mismatch';
  }
  if (
    quote.routeId !== operation.routeId ||
    quote.routeVersion !== operation.routeVersion ||
    quote.priceDigest !== operation.priceDigest ||
    quote.issuer !== lane.issuer ||
    quote.billingNamespace !== lane.billingNamespace
  ) {
    return 'quote_mismatch';
  }
  if (
    Date.parse(binding.deadline) > Date.parse(quote.expiresAt) ||
    Date.parse(binding.deadline) > Date.parse(operation.expiresAt)
  ) {
    return 'deadline_invalid';
  }
  return undefined;
}

/**
 * One fresh T2 transition. On `authorized` the attempt is durably
 * `dispatch_committed` and exactly one permit exists, minted only after the
 * transaction acknowledged. A replay, a restart or a readback never reaches the
 * mint: they find the attempt no longer `reserved`.
 */
export async function authorizeDispatch(
  db: Db,
  context: TrustedContext,
  attemptId: string,
  exactBinding: AttemptBinding,
  signal: AbortSignal,
  deadline: string,
): Promise<AuthorizeResult> {
  const binding = attemptBindingSchema.safeParse(exactBinding);
  const wanted = z.iso.datetime().safeParse(deadline);
  if (
    !binding.success ||
    !wanted.success ||
    !z.uuid().safeParse(attemptId).success ||
    Number.isNaN(Date.parse(deadline))
  ) {
    return { status: 'denied', reason: 'invalid_input' };
  }
  if (signal.aborted) return { status: 'denied', reason: 'aborted' };
  const callerDeadline = new Date(Date.parse(deadline)).toISOString();
  const bindingData = binding.data;
  const bindingDigest = canonicalDigest(bindingData);

  // Monotonic start precedes the database call; validity is measured from it.
  const startMs = productionVault.nowMs();

  const outcome = await runTransition(db, async (tx) => {
    await lockFinance(tx);
    const now = await sampleNow(tx);

    const [attempt] = await tx
      .select()
      .from(usageAttempt)
      .where(eq(usageAttempt.id, attemptId));
    if (attempt === undefined) throw refuse('attempt_missing');
    // Already committed, uncertain, settled or released: never a new permit.
    if (attempt.state !== 'reserved') throw refuse('not_reserved');
    const operation = await findOperationById(tx, attempt.operationId);
    if (operation === undefined) throw refuse('operation_missing');
    const lane = await findLane(tx, operation.laneId);
    if (lane === undefined) throw refuse('lane_missing');
    const admission = admissionOf(operation);
    if (admission === undefined) throw refuse('operation_integrity');
    const quote = quoteSchema.safeParse(attempt.quoteEvidence);
    if (!quote.success) throw refuse('operation_integrity');

    const mismatch = bindingRefusal(
      bindingData,
      attempt,
      operation,
      admission,
      lane,
      quote.data,
    );
    if (mismatch !== undefined) throw refuse(mismatch);
    if (operation.closedToNewAt !== null) throw refuse('operation_closed');
    if (!(await isAfter(tx, operation.expiresAt, now))) {
      throw refuse('operation_expired');
    }
    if (!(await isAfter(tx, quote.data.expiresAt, now))) {
      throw refuse('quote_expired');
    }
    if (!(await isAfter(tx, bindingData.deadline, now))) {
      throw refuse('deadline_invalid');
    }
    if (!(await isAfter(tx, callerDeadline, now))) {
      throw refuse('deadline_invalid');
    }

    const authority = await freshAuthority(
      tx,
      context,
      admission,
      bindingData,
      now,
    );
    if ('refusal' in authority) throw refuse(authority.refusal);

    const account = await findAccount(tx, operation.accountId);
    if (account === undefined || !account.enabled) {
      throw refuse('account_unavailable');
    }
    const gate = await laneEligible(tx, operation.laneId, operation);
    if (gate !== undefined) throw refuse(gate);
    const rules = await currentRules(tx, admission, now);
    if ('refusal' in rules) throw refuse(rules.refusal);

    // Permit expiry: the earliest of every bound, in database time.
    const candidates: SQL[] = [
      sql`${operation.expiresAt}::timestamptz`,
      sql`${quote.data.expiresAt}::timestamptz`,
      sql`${authority.validUntil}::timestamptz`,
      sql`${callerDeadline}::timestamptz`,
      sql`${bindingData.deadline}::timestamptz`,
      sql`${now}::timestamptz + ${PERMIT_CEILING_SECONDS} * interval '1 second'`,
      ...rules.ends,
    ];
    const bound = await tx.execute<{ expiry: string; ms: string }>(sql`
      select e::text as expiry,
        floor(extract(epoch from (e - ${now}::timestamptz)) * 1000)::text as ms
      from (select least(${sql.join(candidates, sql`, `)}) as e) s`);
    const row = bound.rows[0];
    if (row === undefined || !/^-?[0-9]+$/.test(row.ms)) {
      throw refuse('permit_window_closed');
    }
    const validityMs = BigInt(row.ms);
    if (validityMs <= 0n) throw refuse('permit_window_closed');

    const moved = await tx
      .update(usageAttempt)
      .set({
        state: 'dispatch_committed',
        dispatchCommittedAt: now,
        permitExpiresAt: row.expiry,
      })
      .where(
        and(
          eq(usageAttempt.id, attempt.id),
          eq(usageAttempt.state, 'reserved'),
        ),
      )
      .returning({ id: usageAttempt.id });
    // Exactly one fresh transition; anything else rolls back and mints nothing.
    if (moved.length !== 1) throw new Abort({ status: 'conflict' });
    return {
      status: 'committed',
      attemptId: attempt.id,
      operationId: operation.id,
      laneId: operation.laneId,
      validityMs,
      bytesDigest: bindingData.execution.bytesDigest,
    };
  });

  if (outcome.status !== 'committed') return outcome;
  // Committed and acknowledged. Mint only here, never from inside the callback.
  if (signal.aborted) {
    return {
      status: 'committedNoPermit',
      attemptId: outcome.attemptId,
      reason: 'aborted',
    };
  }
  const permit = productionVault.mint({
    attemptId: outcome.attemptId,
    operationId: outcome.operationId,
    laneId: outcome.laneId,
    bindingDigest,
    bytesDigest: outcome.bytesDigest,
    startMs,
    validityMs: outcome.validityMs,
  });
  if (permit === undefined) {
    return {
      status: 'committedNoPermit',
      attemptId: outcome.attemptId,
      reason: 'expired',
    };
  }
  return {
    status: 'authorized',
    permit,
    attemptId: outcome.attemptId,
    operationId: outcome.operationId,
  };
}
