import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  checkRevisionVector,
  mandatoryRuleGap,
  policyDigest,
  requiredScopes,
  resolveSnapshot,
  ruleRemaining,
  scopeId,
  selectorMatches,
  type ScopeRef,
  type ScopeRules,
  type SelectorFacts,
} from './budgets.js';
import {
  findAccount,
  findAttemptByKey,
  findLane,
  findOperationById,
  findOperationByTask,
  isAfter,
  laneEligible,
  laneHasOpenOperation,
  type LaneAdmissionContext,
  type LaneTransport,
  latestPolicy,
  listAttempts,
  listIncidents,
  projectRule,
  readTotals,
  sampleNow,
  type AttemptRow,
  type Db,
  type IncidentRow,
  type LaneRow,
  type OperationRow,
  type Tx,
} from './db/queries.js';
import {
  assertActive,
  committedValue,
  financeTransaction,
  Rollback,
  type FinanceLock,
} from './composition/finance.js';
import { requireRun, type RunRef } from './composition/run.js';
import { usageAttempt, usageObservation, usageOperation } from './db/tables.js';
import {
  checkLivePermissionAdmission,
  associationFromOperationRow,
  associationsEqual,
  livePermissionColumns,
} from './live-permission.js';
import {
  admissionDigest,
  admissionSchema,
  attemptBindingSchema,
  canonicalDigest,
  livePermissionAssociationOf,
  livePermissionAssociationSchema,
  evidenceSchema,
  operationInspectionSchema,
  operationLocatorSchema,
  policyRulesSchema,
  quoteSchema,
  readScopeSchema,
  reasonText,
  scopeRevisionSchema,
  textId,
  digestSchema,
  type Admission,
  type AttemptBinding,
  type FinancialDisposition,
  type MoneyRule,
  type OperationInspection,
  type OperationLocator,
  type Quote,
  type ReadScope,
  type ScopeRevision,
} from './schemas.js';

/*
 * Owner transitions T0 (open), T1 (reserve), T4-close and the read-only inspection.
 * Every transition is one native SQL-only transaction that takes the finance lock
 * first and performs no network call and no nested transaction. A denial writes
 * nothing; it is never proof that nothing was sent.
 */

export type { Db, Tx } from './db/queries.js';

/* ---------- Trusted composition seam ---------- */

/** Bounded, complete, validated current facts read under the actual stable locks. */
export const currentAdmissionSchema = z.strictObject({
  version: z.literal(1),
  transport: z.enum(['scripted', 'live']),
  accountId: z.uuid(),
  actorId: textId,
  beneficiaryUserId: textId,
  purpose: textId,
  storyId: textId.nullable(),
  capability: textId,
  routeId: textId,
  routeVersion: textId,
  providerId: textId,
  modelId: textId,
  priceDigest: digestSchema,
  scopeRevisions: z.array(scopeRevisionSchema).max(100),
  livePermissionAssociation: livePermissionAssociationSchema.optional(),
  /** Latest instant at which the underlying authority is still valid. */
  validUntil: z.iso.datetime(),
  evidenceDigest: digestSchema,
});
export type CurrentAdmission = z.infer<typeof currentAdmissionSchema>;

export type CurrentAdmissionResult =
  | { readonly ok: true; readonly current: unknown }
  | { readonly ok: false; readonly reason: string };

/**
 * Supplied only by trusted composition. It runs inside the finance transaction
 * (stable roots locked actor, payer, resource, ENT; read after lock) and returns
 * the complete current facts or a refusal, never a boolean. No public export.
 */
export interface TrustedContext {
  checkCurrentAdmission(
    tx: Tx,
    admission: Admission,
    binding?: AttemptBinding,
  ): Promise<CurrentAdmissionResult>;
}

/** Owner-only close authority: the operation's own fresh invocation. */
export interface TrustedClose {
  readonly executionInvocationId: string;
  /** Digest of the operation's stored execution binding the caller expects. */
  readonly expectedBindingDigest: string;
}

/* ---------- Results ---------- */

export type DenyReason =
  | 'invalid_input'
  | 'transaction_failed'
  | 'operation_missing'
  | 'operation_closed'
  | 'operation_expired'
  | 'operation_integrity'
  | 'authority_refused'
  | 'authority_drift'
  | 'authority_expired'
  | 'account_unavailable'
  | 'lane_missing'
  | 'lane_not_synthetic'
  | 'lane_not_live_enabled'
  | 'lane_transport_mismatch'
  | 'live_price_digest_mismatch'
  | 'lane_active_operation'
  | 'route_not_approved'
  | 'unresolved_effect'
  | 'unacknowledged_hold'
  | 'resume_required'
  | 'policy_drift'
  | 'story_policy_cutover'
  | 'missing_scope'
  | 'unexpected_scope'
  | 'snapshot_missing'
  | 'too_many_rules'
  | 'mandatory_rule_missing'
  | 'rule_headroom'
  | 'binding_mismatch'
  | 'quote_mismatch'
  | 'quote_expired'
  | 'deadline_invalid'
  | 'cap_exceeded'
  | 'dispatch_limit'
  | 'not_owner'
  | 'run_unbound'
  | 'run_mismatch'
  | 'live_permission_association_required'
  | 'live_permission_association_forbidden'
  | 'live_permission_association_mismatch'
  | 'live_permission_consumed'
  | 'live_permission_opening_consumed'
  | 'live_permission_opening_unavailable'
  | 'live_permission_initialization_uncleared';

interface Refusal {
  readonly status: 'denied';
  readonly reason: DenyReason;
}
interface Conflict {
  readonly status: 'conflict';
}
/** The transaction body finished but COMMIT did not acknowledge: never retry or mint. */
interface CommitUnknown {
  readonly status: 'commitUnknown';
}
type Failure = Refusal | Conflict | CommitUnknown;

export type OpenResult =
  | { readonly status: 'opened'; readonly operationId: string }
  | { readonly status: 'sameOperation'; readonly operationId: string }
  | Failure;

export type ReserveResult =
  | {
      readonly status: 'reserved';
      readonly attemptId: string;
      readonly ordinal: number;
    }
  | {
      readonly status: 'sameReservation';
      readonly attemptId: string;
      readonly ordinal: number;
    }
  | Failure;

export type CloseResult =
  | {
      readonly status: 'closed';
      readonly operationId: string;
      readonly releasedAttempts: number;
    }
  | { readonly status: 'sameClose'; readonly operationId: string }
  | Failure;

const denied = (reason: DenyReason): Refusal => ({ status: 'denied', reason });

/* ---------- Shared helpers ---------- */

const INSTANT_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** Millisecond ISO UTC, so stored text, replay comparison and digests agree. */
function normalizeInstant(value: string): string | undefined {
  if (!INSTANT_MS.test(value)) {
    return undefined;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

const sameInstant = (a: string, b: string): boolean =>
  Date.parse(a) === Date.parse(b);

const sameDigest = (a: unknown, b: unknown): boolean =>
  canonicalDigest(a) === canonicalDigest(b);

const toIso = (value: string): string => new Date(value).toISOString();

const sortVector = (vector: readonly ScopeRevision[]): ScopeRevision[] =>
  [...vector].sort((a, b) =>
    scopeId({ kind: a.scopeKind, key: a.scopeKey }) <
    scopeId({ kind: b.scopeKind, key: b.scopeKey })
      ? -1
      : 1,
  );

/** The immutable admission reconstructed from its stored operation row. */
function admissionOf(row: OperationRow): Admission | undefined {
  const binding = z
    .strictObject({ executionInvocationId: z.uuid() })
    .safeParse(row.executionBinding);
  const vector = z
    .array(scopeRevisionSchema)
    .max(100)
    .safeParse(row.scopeRevisions);
  if (!binding.success || !vector.success) {
    return undefined;
  }
  const rowAssociation = associationFromOperationRow(row);
  if (rowAssociation === 'corrupt') {
    return undefined;
  }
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
    executionInvocationId: binding.data.executionInvocationId,
    capMicrousd: row.capMicrousd.toString(),
    maxPhysicalDispatches: row.maxPhysicalDispatches,
    expiresAt: toIso(row.expiresAt),
    ...(rowAssociation === undefined
      ? {}
      : {
          livePermissionId: rowAssociation.livePermissionId,
          livePermissionDigest: rowAssociation.livePermissionDigest,
          liveMissionKey: rowAssociation.liveMissionKey,
        }),
  });
  if (!parsed.success) {
    return undefined;
  }
  return admissionDigest(parsed.data) === row.admissionDigest
    ? parsed.data
    : undefined;
}

type CurrentFacts = Pick<
  Admission,
  | 'accountId'
  | 'actorId'
  | 'beneficiaryUserId'
  | 'purpose'
  | 'storyId'
  | 'capability'
  | 'routeId'
  | 'routeVersion'
  | 'providerId'
  | 'modelId'
  | 'priceDigest'
  | 'scopeRevisions'
  | 'expiresAt'
>;

/** Authority is checked fresh under the lock; every compared field must match exactly. */
async function checkAuthority(
  tx: Tx,
  context: TrustedContext,
  admission: Admission,
  binding: AttemptBinding | undefined,
  now: string,
): Promise<
  | { readonly ok: false; readonly reason: DenyReason }
  | {
      readonly ok: true;
      readonly current: z.infer<typeof currentAdmissionSchema>;
    }
> {
  const answer = await context.checkCurrentAdmission(tx, admission, binding);
  if (!answer.ok) {
    return { ok: false, reason: 'authority_refused' };
  }
  const parsed = currentAdmissionSchema.safeParse(answer.current);
  if (!parsed.success) {
    return { ok: false, reason: 'authority_refused' };
  }
  const current = parsed.data;
  const wanted: CurrentFacts = admission;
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
  if (fields.some((field) => current[field] !== wanted[field])) {
    return { ok: false, reason: 'authority_drift' };
  }
  if (
    !sameDigest(
      sortVector(current.scopeRevisions),
      sortVector(wanted.scopeRevisions),
    )
  ) {
    return { ok: false, reason: 'authority_drift' };
  }
  // The authority must outlive the operation and must not already have lapsed.
  if (!(await isAfter(tx, current.validUntil, now))) {
    return { ok: false, reason: 'authority_expired' };
  }
  if (Date.parse(current.validUntil) < Date.parse(wanted.expiresAt)) {
    return { ok: false, reason: 'authority_expired' };
  }
  if (
    !associationsEqual(
      current.livePermissionAssociation,
      livePermissionAssociationOf(admission),
    )
  ) {
    return { ok: false, reason: 'authority_drift' };
  }
  return { ok: true, current };
}

function laneAdmissionOf(
  admission: Pick<
    Admission,
    'routeId' | 'routeVersion' | 'providerId' | 'modelId' | 'priceDigest'
  >,
  transport: LaneTransport,
): LaneAdmissionContext {
  return {
    transport,
    routeId: admission.routeId,
    routeVersion: admission.routeVersion,
    providerId: admission.providerId,
    modelId: admission.modelId,
    priceDigest: admission.priceDigest,
  };
}

/** Whose money rules apply: the account's, with the story the expense is attributed to. */
export interface ScopeFacts {
  readonly accountId: string;
  readonly storyId: string | null;
}

export interface Snapshot {
  readonly rules: ScopeRules;
  /** The current revision of every required scope, in required order. */
  readonly revisions: readonly ScopeRevision[];
}

/**
 * Story policies are no longer published or required. One that still holds rules was a
 * binding limit, so it refuses new funding for its story instead of being ignored.
 */
async function storyAwaitsCutover(tx: Tx, storyId: string): Promise<boolean> {
  const row = await latestPolicy(tx, { kind: 'story', key: storyId });
  if (row === undefined) {
    return false;
  }
  const rules = policyRulesSchema.safeParse(row.rules);
  return !rules.success || rules.data.length > 0;
}

/**
 * The one validation of the current monetary snapshot, shared by discovery,
 * affordability, open, reserve and authorize. With a `vector`, it must name exactly
 * the current revision of each required scope.
 */
export async function readSnapshot(
  tx: Tx,
  facts: ScopeFacts,
  vector?: readonly ScopeRevision[],
): Promise<{ readonly refusal: DenyReason } | Snapshot> {
  const required = requiredScopes(facts);
  if (vector !== undefined) {
    const refusal = checkRevisionVector(vector, required);
    if (refusal !== undefined) {
      return { refusal };
    }
  }
  if (facts.storyId !== null && (await storyAwaitsCutover(tx, facts.storyId))) {
    return { refusal: 'story_policy_cutover' };
  }
  const stored = new Map<string, readonly MoneyRule[] | undefined>();
  const revisions: ScopeRevision[] = [];
  for (const scope of required) {
    const row = await latestPolicy(tx, scope);
    if (row === undefined) {
      stored.set(scopeId(scope), undefined);
      continue;
    }
    const rules = policyRulesSchema.safeParse(row.rules);
    if (
      !rules.success ||
      row.digest !==
        policyDigest(scope.kind, scope.key, row.revision, rules.data)
    ) {
      return { refusal: 'policy_drift' };
    }
    const entry = vector?.find(
      (item) => item.scopeKind === scope.kind && item.scopeKey === scope.key,
    );
    if (
      vector !== undefined &&
      (entry?.revision !== row.revision.toString() ||
        entry.digest !== row.digest)
    ) {
      return { refusal: 'policy_drift' };
    }
    stored.set(scopeId(scope), rules.data);
    revisions.push({
      scopeKind: scope.kind,
      scopeKey: scope.key,
      revision: row.revision.toString(),
      digest: row.digest,
    });
  }
  const refusal = resolveSnapshot(required, stored);
  if (refusal !== undefined) {
    return { refusal };
  }
  for (const scope of required) {
    const rules = stored.get(scopeId(scope)) ?? [];
    if (mandatoryRuleGap(scope.kind, rules) !== undefined) {
      return { refusal: 'mandatory_rule_missing' };
    }
  }
  return { rules: stored, revisions };
}

/** One amount to be held, with the operation facts rule selectors match. */
export interface RuleProposal extends SelectorFacts {
  readonly capMicrousd: bigint;
}

/**
 * Project each rule that matches any proposal once, with the same sampled `now`, and
 * require headroom for the caps of exactly the proposals it matches. A cap is the new
 * envelope at open; at reserve and authorize it is 0 because the operation's own hold
 * is already counted. Returns the windows of the matched rules.
 */
export async function checkRules(
  tx: Tx,
  facts: ScopeFacts & { readonly scopeRevisions: readonly ScopeRevision[] },
  proposals: readonly RuleProposal[],
  now: string,
  transport: LaneTransport,
): Promise<
  | { readonly refusal: DenyReason }
  | { readonly windows: readonly MoneyRule['window'][] }
> {
  const snapshot = await readSnapshot(tx, facts, facts.scopeRevisions);
  if ('refusal' in snapshot) {
    return snapshot;
  }
  const windows: MoneyRule['window'][] = [];
  for (const scope of requiredScopes(facts) as ScopeRef[]) {
    for (const rule of snapshot.rules.get(scopeId(scope)) ?? []) {
      const matching = proposals.filter((proposal) =>
        selectorMatches(rule.selector, proposal),
      );
      if (matching.length === 0) {
        continue;
      }
      const needed = matching.reduce((sum, p) => sum + p.capMicrousd, 0n);
      const projection = await projectRule(tx, rule, scope, now, transport);
      const remaining = ruleRemaining({
        scope,
        key: rule.key,
        limitMicrousd: BigInt(rule.limitMicrousd),
        settledInWindow: projection.settledInWindow,
        held: projection.held,
      });
      if (remaining < needed) {
        return { refusal: 'rule_headroom' };
      }
      windows.push(rule.window);
    }
  }
  return { windows };
}

/** Account enabled and lane eligible for the exact route. */
async function checkAccountAndLane(
  tx: Tx,
  accountId: string,
  laneId: string,
  context: LaneAdmissionContext,
): Promise<DenyReason | undefined> {
  const account = await findAccount(tx, accountId);
  if (account === undefined || !account.enabled) {
    return 'account_unavailable';
  }
  return laneEligible(tx, laneId, context);
}

/* ---------- T0: open the whole-task envelope ---------- */

export async function openOperation(
  db: Db,
  context: TrustedContext,
  input: Admission,
): Promise<OpenResult> {
  const parsed = parseOpen(input);
  if ('status' in parsed) {
    return parsed;
  }
  return committedValue<OpenResult, Failure>(
    await financeTransaction(db, (tx, fin) => openIn(tx, fin, context, parsed)),
  );
}

export interface ParsedOpen {
  readonly admission: Admission;
  readonly admissionDigest: string;
  readonly operationId: string;
}

/** Validation before any transaction opens; the same parse serves both entry points. */
export function parseOpen(input: Admission): ParsedOpen | Refusal {
  const parsed = admissionSchema.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const expiresAt = normalizeInstant(parsed.data.expiresAt);
  if (expiresAt === undefined) {
    return denied('invalid_input');
  }
  const admission: Admission = { ...parsed.data, expiresAt };
  return {
    admission,
    admissionDigest: admissionDigest(admission),
    operationId: randomUUID(),
  };
}

/** Transaction-scoped T0: every refusal is returned before the first write. */
export async function openIn(
  tx: Tx,
  fin: FinanceLock,
  context: TrustedContext,
  input: ParsedOpen,
): Promise<OpenResult> {
  assertActive(fin, tx);
  const { admission, admissionDigest, operationId } = input;
  const now = await sampleNow(tx);

  const existing = await findOperationByTask(
    tx,
    admission.taskNamespace,
    admission.taskId,
  );
  if (existing !== undefined) {
    return existing.admissionDigest === admissionDigest
      ? { status: 'sameOperation', operationId: existing.id }
      : { status: 'conflict' };
  }

  if (!(await isAfter(tx, admission.expiresAt, now))) {
    return denied('operation_expired');
  }
  const authority = await checkAuthority(
    tx,
    context,
    admission,
    undefined,
    now,
  );
  if (!authority.ok) {
    return denied(authority.reason);
  }
  const lane = await checkAccountAndLane(
    tx,
    admission.accountId,
    admission.laneId,
    laneAdmissionOf(admission, authority.current.transport),
  );
  if (lane !== undefined) {
    return denied(lane);
  }
  if (
    authority.current.transport === 'live' &&
    (await laneHasOpenOperation(tx, admission.laneId))
  ) {
    return denied('lane_active_operation');
  }
  const operationTransport = authority.current.transport;
  const rules = await checkRules(
    tx,
    admission,
    [{ ...admission, capMicrousd: BigInt(admission.capMicrousd) }],
    now,
    operationTransport,
  );
  if ('refusal' in rules) {
    return denied(rules.refusal);
  }

  const permission = await checkLivePermissionAdmission(tx, fin, admission, {
    transport: operationTransport,
    ...(authority.current.livePermissionAssociation === undefined
      ? {}
      : {
          livePermissionAssociation:
            authority.current.livePermissionAssociation,
        }),
  });
  if (permission !== undefined) {
    return denied(permission);
  }

  await tx.insert(usageOperation).values({
    id: operationId,
    taskNamespace: admission.taskNamespace,
    taskId: admission.taskId,
    accountId: admission.accountId,
    laneId: admission.laneId,
    actorId: admission.actorId,
    beneficiaryUserId: admission.beneficiaryUserId,
    purpose: admission.purpose,
    storyId: admission.storyId,
    capability: admission.capability,
    routeId: admission.routeId,
    routeVersion: admission.routeVersion,
    providerId: admission.providerId,
    modelId: admission.modelId,
    priceDigest: admission.priceDigest,
    admissionDigest,
    scopeRevisions: admission.scopeRevisions,
    executionBinding: {
      executionInvocationId: admission.executionInvocationId,
    },
    capMicrousd: BigInt(admission.capMicrousd),
    maxPhysicalDispatches: admission.maxPhysicalDispatches,
    expiresAt: admission.expiresAt,
    createdAt: now,
    ...livePermissionColumns(admission),
  });
  return { status: 'opened', operationId };
}

/* ---------- T1: reserve one physical attempt ---------- */

/** All immutable fields of an existing reservation against the requested one. */
function sameReservationFacts(
  row: AttemptRow,
  wanted: {
    readonly binding: AttemptBinding;
    readonly quote: Quote;
    readonly wireDigest: string;
    readonly quoteDigest: string;
  },
): boolean {
  return (
    row.logicalAttemptId === wanted.binding.logicalAttemptId &&
    row.physicalDispatchKey === wanted.binding.physicalDispatchKey &&
    row.wireDigest === wanted.wireDigest &&
    row.quoteDigest === wanted.quoteDigest &&
    row.reservedMicrousd === BigInt(wanted.quote.boundMicrousd) &&
    sameInstant(row.quoteExpiresAt, wanted.quote.expiresAt) &&
    sameDigest(row.executionBinding, wanted.binding.execution) &&
    sameDigest(row.quoteEvidence, wanted.quote)
  );
}

function bindingMatches(
  row: OperationRow,
  lane: LaneRow,
  binding: AttemptBinding,
  quote: Quote,
  quoteDigest: string,
): DenyReason | undefined {
  const admission = admissionOf(row);
  if (admission === undefined) {
    return 'operation_integrity';
  }
  if (
    binding.operationId !== row.id ||
    binding.taskNamespace !== row.taskNamespace ||
    binding.taskId !== row.taskId ||
    binding.execution.executionInvocationId !==
      admission.executionInvocationId ||
    binding.routeId !== row.routeId ||
    binding.routeVersion !== row.routeVersion ||
    binding.priceDigest !== row.priceDigest ||
    binding.issuer !== lane.issuer ||
    binding.billingNamespace !== lane.billingNamespace ||
    binding.quoteDigest !== quoteDigest ||
    !sameDigest(binding.execution, quote.executionBinding)
  ) {
    return 'binding_mismatch';
  }
  if (
    quote.routeId !== row.routeId ||
    quote.routeVersion !== row.routeVersion ||
    quote.priceDigest !== row.priceDigest ||
    quote.issuer !== lane.issuer ||
    quote.billingNamespace !== lane.billingNamespace
  ) {
    return 'quote_mismatch';
  }
  if (
    Date.parse(binding.deadline) > Date.parse(quote.expiresAt) ||
    Date.parse(binding.deadline) > Date.parse(row.expiresAt)
  ) {
    return 'deadline_invalid';
  }
  return undefined;
}

export async function reserveAttempt(
  db: Db,
  context: TrustedContext,
  operationId: string,
  bindingInput: AttemptBinding,
  quoteInput: Quote,
): Promise<ReserveResult> {
  const parsed = parseReserve(operationId, bindingInput, quoteInput);
  if ('status' in parsed) {
    return parsed;
  }
  return committedValue<ReserveResult, Failure>(
    await financeTransaction(db, (tx, fin) =>
      reserveIn(tx, fin, context, parsed, undefined),
    ),
  );
}

export interface ParsedReserve {
  readonly operationId: string;
  readonly binding: AttemptBinding;
  readonly quote: Quote;
  readonly quoteDigest: string;
  readonly attemptId: string;
}

/** Validation before any transaction opens; the same parse serves both entry points. */
export function parseReserve(
  operationId: string,
  bindingInput: AttemptBinding,
  quoteInput: Quote,
): ParsedReserve | Refusal {
  const binding = attemptBindingSchema.safeParse(bindingInput);
  const quote = quoteSchema.safeParse(quoteInput);
  if (
    !binding.success ||
    !quote.success ||
    !z.uuid().safeParse(operationId).success
  ) {
    return denied('invalid_input');
  }
  return {
    operationId,
    binding: binding.data,
    quote: quote.data,
    quoteDigest: canonicalDigest(quote.data),
    attemptId: randomUUID(),
  };
}

/** Transaction-scoped T1: every refusal is returned before the first write. */
export async function reserveIn(
  tx: Tx,
  fin: FinanceLock,
  context: TrustedContext,
  input: ParsedReserve,
  run: RunRef | undefined,
): Promise<ReserveResult> {
  assertActive(fin, tx);
  const { operationId, quoteDigest, attemptId } = input;
  const bindingData = input.binding;
  const quoteData = input.quote;
  const bound = BigInt(quoteData.boundMicrousd);
  const now = await sampleNow(tx);

  const row = await findOperationById(tx, operationId);
  if (row === undefined) {
    return denied('operation_missing');
  }
  if (run !== undefined) {
    const mismatch = requireRun(row, run);
    if (mismatch !== undefined) {
      return denied(mismatch);
    }
  }
  const lane = await findLane(tx, row.laneId);
  if (lane === undefined) {
    return denied('lane_missing');
  }

  // Exact replay is decided before any current-state check and adds no count.
  const prior = await findAttemptByKey(
    tx,
    row.id,
    bindingData.physicalDispatchKey,
  );
  if (prior !== undefined) {
    return sameReservationFacts(prior, {
      binding: bindingData,
      quote: quoteData,
      wireDigest: quoteData.wireDigest,
      quoteDigest,
    })
      ? {
          status: 'sameReservation',
          attemptId: prior.id,
          ordinal: prior.ordinal,
        }
      : { status: 'conflict' };
  }

  const mismatch = bindingMatches(
    row,
    lane,
    bindingData,
    quoteData,
    quoteDigest,
  );
  if (mismatch !== undefined) {
    return denied(mismatch);
  }
  const admission = admissionOf(row);
  if (admission === undefined) {
    return denied('operation_integrity');
  }
  if (row.closedToNewAt !== null) {
    return denied('operation_closed');
  }
  if (!(await isAfter(tx, row.expiresAt, now))) {
    return denied('operation_expired');
  }
  if (!(await isAfter(tx, quoteData.expiresAt, now))) {
    return denied('quote_expired');
  }
  const authority = await checkAuthority(
    tx,
    context,
    admission,
    bindingData,
    now,
  );
  if (!authority.ok) {
    return denied(authority.reason);
  }
  const gate = await checkAccountAndLane(
    tx,
    row.accountId,
    row.laneId,
    laneAdmissionOf(admission, authority.current.transport),
  );
  if (gate !== undefined) {
    return denied(gate);
  }
  const operationTransport = lane.transport as LaneTransport;
  const rules = await checkRules(
    tx,
    admission,
    [{ ...admission, capMicrousd: 0n }],
    now,
    operationTransport,
  );
  if ('refusal' in rules) {
    return denied(rules.refusal);
  }

  const totals = await readTotals(tx, row.id);
  if (totals === undefined) {
    return denied('operation_missing');
  }
  if (bound > totals.unreserved) {
    return denied('cap_exceeded');
  }
  const attempts = await listAttempts(tx, row.id);
  if (attempts.length >= row.maxPhysicalDispatches) {
    return denied('dispatch_limit');
  }
  const ordinal = attempts.length + 1;

  await tx.insert(usageAttempt).values({
    id: attemptId,
    operationId: row.id,
    laneId: row.laneId,
    logicalAttemptId: bindingData.logicalAttemptId,
    physicalDispatchKey: bindingData.physicalDispatchKey,
    executionBinding: bindingData.execution,
    wireDigest: quoteData.wireDigest,
    quoteDigest,
    quoteEvidence: quoteData,
    reservedMicrousd: bound,
    ordinal,
    createdAt: now,
    quoteExpiresAt: quoteData.expiresAt,
    state: 'reserved',
  });
  return { status: 'reserved', attemptId, ordinal };
}

/* ---------- Reserved-only release and owner close ---------- */

/**
 * Release one unsent reservation: append the release observation, then move the
 * row by conditional update. Only a `reserved` row can be released; committed and
 * uncertain rows keep their pending bound. The ordinal is never reused.
 */
export async function releaseReservedAttempt(
  tx: Tx,
  operation: OperationRow,
  lane: LaneRow,
  attempt: AttemptRow,
  releaseDigest: string,
  now: string,
): Promise<void> {
  const evidence = evidenceSchema.parse({
    version: 1,
    operationId: operation.id,
    physicalDispatchKey: attempt.physicalDispatchKey,
    logicalAttemptId: attempt.logicalAttemptId,
    executionInvocationId: z
      .strictObject({ executionInvocationId: z.uuid() })
      .parse(operation.executionBinding).executionInvocationId,
    routeId: operation.routeId,
    issuer: lane.issuer,
    billingNamespace: lane.billingNamespace,
    providerEffectId: null,
    amountLexeme: null,
    final: false,
    measurements: [],
    evidenceDigest: canonicalDigest({ releaseDigest, attemptId: attempt.id }),
  });
  const observationId = randomUUID();
  const digest = canonicalDigest({
    kind: 'release_reserved',
    evidence,
    actorId: operation.actorId,
    source: 'runtime',
  });
  await tx.insert(usageObservation).values({
    id: observationId,
    attemptId: attempt.id,
    kind: 'release_reserved',
    evidence,
    digest,
    actorId: operation.actorId,
    source: 'runtime',
    observedAt: now,
    requiresHold: false,
    holdLaneRevision: null,
  });
  const moved = await tx
    .update(usageAttempt)
    .set({
      state: 'released',
      releaseObservationId: observationId,
      finalizedAt: now,
    })
    .where(
      and(eq(usageAttempt.id, attempt.id), eq(usageAttempt.state, 'reserved')),
    )
    .returning({ id: usageAttempt.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }
}

export type ReleaseReservedResult =
  | { readonly status: 'released'; readonly attemptId: string }
  | {
      readonly status: 'denied';
      readonly reason: DenyReason | 'attempt_missing' | 'not_reserved';
    };

/**
 * Release one unsent reservation inside the caller's transaction. The attempt row
 * is locked and must still be `reserved`; committed and uncertain rows and a
 * replay are refused with no write. Every refusal is returned before the write.
 */
export async function releaseReservedIn(
  tx: Tx,
  fin: FinanceLock,
  run: RunRef | undefined,
  attemptId: string,
  reason: string,
): Promise<ReleaseReservedResult> {
  assertActive(fin, tx);
  if (
    !z.uuid().safeParse(attemptId).success ||
    !reasonText.safeParse(reason).success
  ) {
    return denied('invalid_input');
  }
  const now = await sampleNow(tx);
  const [attempt] = await tx
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.id, attemptId))
    .for('update');
  if (attempt === undefined) {
    return { status: 'denied', reason: 'attempt_missing' };
  }
  if (attempt.state !== 'reserved') {
    return { status: 'denied', reason: 'not_reserved' };
  }
  const operation = await findOperationById(tx, attempt.operationId);
  if (operation === undefined) {
    return denied('operation_missing');
  }
  if (run !== undefined) {
    const mismatch = requireRun(operation, run);
    if (mismatch !== undefined) {
      return denied(mismatch);
    }
  }
  const lane = await findLane(tx, operation.laneId);
  if (lane === undefined) {
    return denied('lane_missing');
  }
  const releaseDigest = canonicalDigest({ version: 1, attemptId, reason });
  await releaseReservedAttempt(
    tx,
    operation,
    lane,
    attempt,
    releaseDigest,
    now,
  );
  return { status: 'released', attemptId };
}

export async function closeOperation(
  db: Db,
  trusted: TrustedClose,
  operationId: string,
  reason: string,
): Promise<CloseResult> {
  const parsed = parseClose(trusted, operationId, reason);
  if ('status' in parsed) {
    return parsed;
  }
  return committedValue<CloseResult, Failure>(
    await financeTransaction(db, (tx, fin) => closeIn(tx, fin, parsed)),
  );
}

export interface ParsedClose {
  readonly trusted: TrustedClose;
  readonly operationId: string;
  readonly reason: string;
  readonly closeDigest: string;
}

/** Validation before any transaction opens; the same parse serves both entry points. */
export function parseClose(
  trusted: TrustedClose,
  operationId: string,
  reason: string,
): ParsedClose | Refusal {
  const text = reasonText.safeParse(reason);
  if (
    !text.success ||
    !z.uuid().safeParse(operationId).success ||
    !z.uuid().safeParse(trusted.executionInvocationId).success ||
    !digestSchema.safeParse(trusted.expectedBindingDigest).success
  ) {
    return denied('invalid_input');
  }
  return {
    trusted,
    operationId,
    reason,
    closeDigest: canonicalDigest({
      version: 1,
      operationId,
      expectedBindingDigest: trusted.expectedBindingDigest,
      reason,
    }),
  };
}

/** Transaction-scoped close: refusals are returned before the first write. */
export async function closeIn(
  tx: Tx,
  fin: FinanceLock,
  input: ParsedClose,
): Promise<CloseResult> {
  assertActive(fin, tx);
  const { trusted, operationId, reason, closeDigest } = input;
  const now = await sampleNow(tx);

  const row = await findOperationById(tx, operationId);
  if (row === undefined) {
    return denied('operation_missing');
  }
  const owner = z
    .strictObject({ executionInvocationId: z.uuid() })
    .safeParse(row.executionBinding);
  if (!owner.success) {
    return denied('operation_integrity');
  }
  // Only the owning fresh invocation closes; observers cannot.
  if (owner.data.executionInvocationId !== trusted.executionInvocationId) {
    return denied('not_owner');
  }
  if (canonicalDigest(row.executionBinding) !== trusted.expectedBindingDigest) {
    return { status: 'conflict' };
  }
  if (row.closedToNewAt !== null) {
    return row.closeDigest === closeDigest
      ? { status: 'sameClose', operationId: row.id }
      : { status: 'conflict' };
  }
  const lane = await findLane(tx, row.laneId);
  if (lane === undefined) {
    return denied('lane_missing');
  }

  const closed = await tx
    .update(usageOperation)
    .set({ closedToNewAt: now, closeReason: reason, closeDigest })
    .where(
      and(eq(usageOperation.id, row.id), isNull(usageOperation.closedToNewAt)),
    )
    .returning({ id: usageOperation.id });
  if (closed.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }

  // Only reserved (never sent) rows are released; committed and uncertain
  // attempts keep their pending bound.
  const reserved = (await listAttempts(tx, row.id)).filter(
    (attempt) => attempt.state === 'reserved',
  );
  for (const attempt of reserved) {
    await releaseReservedAttempt(tx, row, lane, attempt, closeDigest, now);
  }
  return {
    status: 'closed',
    operationId: row.id,
    releasedAttempts: reserved.length,
  };
}

/* ---------- Read-only inspection (public root) ---------- */

export function dispositionOf(input: {
  readonly state: string;
  readonly conflict: boolean;
  readonly unresolvedIncident: boolean;
}): FinancialDisposition {
  if (input.state === 'released') {
    return 'definitelyUnsent';
  }
  if (input.conflict) {
    return 'conflict';
  }
  if (input.state === 'uncertain') {
    return 'uncertain';
  }
  if (input.state === 'settled') {
    return input.unresolvedIncident ? 'held' : 'settled';
  }
  return 'pending';
}

const PRIORITY: readonly FinancialDisposition[] = [
  'conflict',
  'uncertain',
  'held',
  'pending',
  'settled',
  'definitelyUnsent',
];

export function operationDisposition(
  attempts: readonly FinancialDisposition[],
  closedToNew: boolean,
): FinancialDisposition {
  if (attempts.length === 0) {
    return closedToNew ? 'settled' : 'pending';
  }
  return PRIORITY.find((item) => attempts.includes(item)) ?? 'pending';
}

export async function inspectOperation(
  db: Db,
  locator: OperationLocator,
  scope: ReadScope,
): Promise<OperationInspection | null> {
  const parsed = parseInspect(locator, scope);
  if (parsed === null) {
    return null;
  }
  const outcome = await financeTransaction(db, (tx, fin) =>
    inspectIn(tx, fin, parsed),
  );
  return outcome.status === 'committed' ? outcome.value : null;
}

export interface ParsedInspect {
  readonly where: OperationLocator;
  readonly bound: ReadScope;
}

/** Validation before any transaction opens; `null` is the one bounded refusal. */
export function parseInspect(
  locator: OperationLocator,
  scope: ReadScope,
): ParsedInspect | null {
  const where = operationLocatorSchema.safeParse(locator);
  const bound = readScopeSchema.safeParse(scope);
  if (!where.success || !bound.success) {
    return null;
  }
  return { where: where.data, bound: bound.data };
}

/**
 * An incident is resolved only when acknowledged and the lane has resumed past
 * its hold revision. Inspection and publication clearance share this predicate.
 */
export const incidentUnresolved = (
  incident: Pick<IncidentRow, 'acknowledged' | 'holdLaneRevision'>,
  lane: Pick<LaneRow, 'lastResumeRevision'>,
): boolean =>
  !incident.acknowledged ||
  lane.lastResumeRevision <= incident.holdLaneRevision;

/** Transaction-scoped read-only inspection. */
export async function inspectIn(
  tx: Tx,
  fin: FinanceLock,
  input: ParsedInspect,
): Promise<OperationInspection | null> {
  assertActive(fin, tx);
  const { where, bound } = input;
  const row =
    where.by === 'id'
      ? await findOperationById(tx, where.operationId)
      : await findOperationByTask(tx, where.taskNamespace, where.taskId);
  // Missing and unauthorized are the same bounded refusal.
  if (
    row === undefined ||
    row.actorId !== bound.actorId ||
    row.accountId !== bound.accountId ||
    row.purpose !== bound.purpose
  ) {
    return null;
  }
  const totals = await readTotals(tx, row.id);
  const lane = await findLane(tx, row.laneId);
  if (totals === undefined || lane === undefined) {
    return null;
  }
  const attempts = await listAttempts(tx, row.id);
  const incidents = await listIncidents(tx, row.id);
  const unresolved = (attemptId: string) =>
    incidents.filter(
      (item) => item.attemptId === attemptId && incidentUnresolved(item, lane),
    );
  const items = attempts.map((attempt) => {
    const open = unresolved(attempt.id);
    return {
      attempt,
      disposition: dispositionOf({
        state: attempt.state,
        conflict: open.some((item) => item.kind === 'conflict'),
        unresolvedIncident: open.length > 0,
      }),
      held: open.length > 0,
    };
  });
  const disposition = operationDisposition(
    items.map((item) => item.disposition),
    row.closedToNewAt !== null,
  );
  const value = operationInspectionSchema.parse({
    operationId: row.id,
    taskNamespace: row.taskNamespace,
    taskId: row.taskId,
    closedToNew: row.closedToNewAt !== null,
    held: items.some((item) => item.held),
    totals: {
      settledMicrousd: totals.settled.toString(),
      pendingMicrousd: totals.pending.toString(),
      unreservedMicrousd: totals.unreserved.toString(),
      holdMicrousd: totals.hold.toString(),
    },
    disposition,
    attempts: items.map(({ attempt, disposition: item }) => ({
      attemptId: attempt.id,
      physicalDispatchKey: attempt.physicalDispatchKey,
      ordinal: attempt.ordinal,
      state: attempt.state,
      reservedMicrousd: attempt.reservedMicrousd.toString(),
      disposition: item,
    })),
  });
  return value;
}
