import type { Database } from '@offscreen/db';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  policyDigest,
  selectorEntries,
  type ScopeRef,
  type SelectorFacts,
} from '../budgets.js';
import {
  operationBindingSchema,
  policyRulesSchema,
  routeApprovalsSchema,
  type MoneyRule,
} from '../schemas.js';
import {
  usageAccount,
  usageAttempt,
  usageLane,
  usageOperation,
  usagePolicyRevision,
} from './tables.js';

/** The native Drizzle client and its native transaction. */
export type Db = Database['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type OperationRow = typeof usageOperation.$inferSelect;
export type AttemptRow = typeof usageAttempt.$inferSelect;
export type LaneRow = typeof usageLane.$inferSelect;
export type AccountRow = typeof usageAccount.$inferSelect;

/** One serialization point for every finance mutation. */
const FINANCE_LOCK_KEY = 714092631;

/**
 * First statement of every owner mutation and readback. Fails fast rather than
 * queueing indefinitely; no polling, no retry.
 */
export async function lockFinance(tx: Tx): Promise<void> {
  await tx.execute(sql`set local lock_timeout = '1s'`);
  await tx.execute(
    sql`select pg_advisory_xact_lock(${sql.raw(String(FINANCE_LOCK_KEY))}::bigint)`,
  );
}

/**
 * One exact timestamp per admission, as database text so no precision is lost to
 * JavaScript milliseconds. Taken after the lock.
 */
export async function sampleNow(tx: Tx): Promise<string> {
  const result = await tx.execute<{ now: string }>(
    sql`select clock_timestamp()::text as now`,
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error('Database returned no clock reading');
  }
  return row.now;
}

/** Strict comparison of two instants inside the database (no JS rounding). */
export async function isAfter(
  tx: Tx,
  later: string,
  earlier: string,
): Promise<boolean> {
  const result = await tx.execute<{ ok: boolean }>(
    sql`select ${later}::timestamptz > ${earlier}::timestamptz as ok`,
  );
  return result.rows[0]?.ok === true;
}

const INTEGER_TEXT = /^[0-9]+$/;

/** Exact numeric text from SQL to bigint; anything else is a defect, not a value. */
export function integerText(value: unknown): bigint {
  if (typeof value !== 'string' || !INTEGER_TEXT.test(value)) {
    throw new TypeError('Database returned a non-integer amount');
  }
  return BigInt(value);
}

/* ---------- Finance-lock reads of authoritative rows ---------- */

export async function findOperationByTask(
  tx: Tx,
  taskNamespace: string,
  taskId: string,
): Promise<OperationRow | undefined> {
  const [row] = await tx
    .select()
    .from(usageOperation)
    .where(
      and(
        eq(usageOperation.taskNamespace, taskNamespace),
        eq(usageOperation.taskId, taskId),
      ),
    );
  return row;
}

export async function findOperationById(
  tx: Tx,
  operationId: string,
): Promise<OperationRow | undefined> {
  const [row] = await tx
    .select()
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId));
  return row;
}

export async function findLane(
  tx: Tx,
  laneId: string,
): Promise<LaneRow | undefined> {
  const [row] = await tx
    .select()
    .from(usageLane)
    .where(eq(usageLane.id, laneId));
  return row;
}

export async function findAccount(
  tx: Tx,
  accountId: string,
): Promise<AccountRow | undefined> {
  const [row] = await tx
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.id, accountId));
  return row;
}

/** Bounded by max_physical_dispatches (<= 1000). */
export async function listAttempts(
  tx: Tx,
  operationId: string,
): Promise<AttemptRow[]> {
  return tx
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId))
    .orderBy(asc(usageAttempt.ordinal))
    .limit(1000);
}

export async function findAttemptByKey(
  tx: Tx,
  operationId: string,
  physicalDispatchKey: string,
): Promise<AttemptRow | undefined> {
  const [row] = await tx
    .select()
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        eq(usageAttempt.physicalDispatchKey, physicalDispatchKey),
      ),
    );
  return row;
}

/* ---------- Column-limited reads ---------- */

/*
 * The allowance login may read only the columns listed in
 * infra/development/admin-allowance-grants.sql. Whole-row selects fail for it, so
 * everything Administration runs names its columns. Change both together.
 */

/** Every payer row of one user, disabled ones included. Two rows means ambiguous. */
export function findOwnerAccounts(tx: Tx, ownerUserId: string) {
  return tx
    .select({
      id: usageAccount.id,
      enabled: usageAccount.enabled,
      revision: usageAccount.revision,
    })
    .from(usageAccount)
    .where(eq(usageAccount.ownerUserId, ownerUserId))
    .limit(2);
}

/**
 * Immutable metadata of one operation for its trusted composer. Not clearance,
 * authorization or permission to dispatch. `executionInvocationId` is undefined
 * when the stored binding does not parse, so callers that need it refuse.
 */
export interface OperationIdentity {
  readonly transport: LaneTransport;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly priceDigest: string;
  readonly actorId: string;
  readonly accountId: string;
  readonly purpose: string;
  readonly expiresAt: string;
  readonly executionInvocationId: string | undefined;
  /** Admitted under a retired live mission permission. */
  readonly missionAdmitted: boolean;
}

/** Runs on the caller's executor; undefined when the operation does not exist. */
export async function readOperationIdentity(
  db: Db | Tx,
  operationId: string,
): Promise<OperationIdentity | undefined> {
  const [row] = await db
    .select({
      transport: usageLane.transport,
      routeId: usageOperation.routeId,
      routeVersion: usageOperation.routeVersion,
      priceDigest: usageOperation.priceDigest,
      actorId: usageOperation.actorId,
      accountId: usageOperation.accountId,
      purpose: usageOperation.purpose,
      expiresAt: usageOperation.expiresAt,
      executionBinding: usageOperation.executionBinding,
      livePermissionId: usageOperation.livePermissionId,
    })
    .from(usageOperation)
    .innerJoin(usageLane, eq(usageLane.id, usageOperation.laneId))
    .where(eq(usageOperation.id, operationId));
  if (!row) {
    return undefined;
  }
  const { executionBinding, livePermissionId, transport, ...identity } = row;
  const binding = operationBindingSchema.safeParse(executionBinding);
  return {
    ...identity,
    transport: transport as LaneTransport,
    executionInvocationId: binding.success
      ? binding.data.executionInvocationId
      : undefined,
    missionAdmitted: livePermissionId !== null,
  };
}

const LANE_ADMIN_LIST_LIMIT = 3;

export type LaneTransport = 'scripted' | 'live';

/** Brief lane facts for administration: live plus scripted at most, else ambiguous. */
export type LaneBrief = {
  readonly id: string;
  readonly transport: LaneTransport;
  readonly mode: string;
  readonly revision: bigint;
  readonly lastResumeRevision: bigint;
};

/** Every lane, bounded so duplicate same-transport rows fail closed. */
export function findLanesForAdministration(tx: Tx) {
  return tx
    .select({
      id: usageLane.id,
      transport: usageLane.transport,
      mode: usageLane.mode,
      revision: usageLane.revision,
      lastResumeRevision: usageLane.lastResumeRevision,
    })
    .from(usageLane)
    .limit(LANE_ADMIN_LIST_LIMIT);
}

export type AdministrativeLanePick =
  | { readonly status: 'missing' }
  | { readonly status: 'ambiguous_same_transport' }
  | {
      readonly status: 'picked';
      readonly lane: LaneBrief;
      readonly transport: LaneTransport;
    };

/**
 * Deterministic administration lane: one live lane when present, otherwise the sole
 * scripted lane. Fails closed on duplicate transport or an unexpected lane count.
 */
export async function pickAdministrativeLane(
  tx: Tx,
): Promise<AdministrativeLanePick> {
  const lanes = await findLanesForAdministration(tx);
  if (lanes.length === 0) {
    return { status: 'missing' };
  }
  const live = lanes.filter((lane) => lane.transport === 'live');
  const scripted = lanes.filter((lane) => lane.transport === 'scripted');
  if (
    live.length > 1 ||
    scripted.length > 1 ||
    lanes.length > live.length + scripted.length
  ) {
    return { status: 'ambiguous_same_transport' };
  }
  const [chosen] = live.length === 1 ? live : scripted;
  if (chosen === undefined) {
    return { status: 'missing' };
  }
  const lane: LaneBrief = {
    id: chosen.id,
    transport: chosen.transport as LaneTransport,
    mode: chosen.mode,
    revision: chosen.revision,
    lastResumeRevision: chosen.lastResumeRevision,
  };
  return {
    status: 'picked',
    lane,
    transport: lane.transport,
  };
}

/**
 * Latest immutable revision of one scope in one lane's policy, with the stored digest
 * of its rules. Undefined when none was ever published. The same columns the
 * allowance login may read.
 */
export async function latestPolicy(tx: Tx, laneId: string, scope: ScopeRef) {
  const [row] = await tx
    .select({
      revision: usagePolicyRevision.revision,
      rules: usagePolicyRevision.rules,
      digest: usagePolicyRevision.digest,
    })
    .from(usagePolicyRevision)
    .where(
      and(
        eq(usagePolicyRevision.laneId, laneId),
        eq(usagePolicyRevision.scopeKind, scope.kind),
        eq(usagePolicyRevision.scopeKey, scope.key),
      ),
    )
    .orderBy(desc(usagePolicyRevision.revision))
    .limit(1);
  return row;
}

/**
 * The latest revision of one scope, trusted only when its rules parse and match the
 * digest stored with them. Missing and untrusted are distinct: each caller maps them.
 */
export async function readTrustedPolicy(
  tx: Tx,
  laneId: string,
  scope: ScopeRef,
) {
  const row = await latestPolicy(tx, laneId, scope);
  if (row === undefined) {
    return { status: 'missing' } as const;
  }
  const rules = policyRulesSchema.safeParse(row.rules);
  if (
    !rules.success ||
    policyDigest(scope.kind, scope.key, row.revision, rules.data) !== row.digest
  ) {
    return { status: 'untrusted' } as const;
  }
  return {
    status: 'trusted',
    revision: row.revision,
    digest: row.digest,
    rules: rules.data,
  } as const;
}

/**
 * The rules of the latest retired story policy in each lane. Story policies are no
 * longer published; one that still holds rules refuses new funding for its story.
 */
export async function retiredStoryPolicyRules(
  tx: Tx,
  storyId: string,
): Promise<unknown[]> {
  const rows = await tx
    .selectDistinctOn([usagePolicyRevision.laneId], {
      rules: usagePolicyRevision.rules,
    })
    .from(usagePolicyRevision)
    .where(
      and(
        eq(usagePolicyRevision.scopeKind, 'story'),
        eq(usagePolicyRevision.scopeKey, storyId),
      ),
    )
    .orderBy(usagePolicyRevision.laneId, desc(usagePolicyRevision.revision));
  return rows.map((row) => row.rules);
}

/** A database instant as the UTC ISO text that leaves the package. */
export async function toUtcIso(tx: Tx, instant: string): Promise<string> {
  const result = await tx.execute<{ iso: string }>(
    sql`select to_char(${instant}::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as iso`,
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error('Database returned no UTC instant');
  }
  return row.iso;
}

/* ---------- A / P / U / H ---------- */

const PENDING_STATES = sql`('reserved', 'dispatch_committed', 'uncertain')`;

/** An attempt's settled charge in micro-USD, rounded up per attempt before any sum. */
const SETTLED_CHARGE = sql`ceil(a.actual_usd * 1000000)`;

/** Per operation `o` over its attempts `a`, grouped by `o.id`: cap, open, A and P. */
const OPERATION_FACTS = sql`o.cap_microusd as cap, (o.closed_to_new_at is null) as open,
        coalesce(sum(${SETTLED_CHARGE}) filter (where a.state = 'settled'), 0) as a,
        coalesce(sum(a.reserved_microusd) filter (where a.state in ${PENDING_STATES}), 0) as p`;

/** U over a row `t` of OPERATION_FACTS: the unspent cap while open, never negative. */
const UNRESERVED = sql`case when t.open then greatest(0, t.cap - t.a - t.p) else 0 end`;

export interface OperationTotalsRead {
  readonly capMicrousd: bigint;
  readonly open: boolean;
  readonly settled: bigint;
  readonly pending: bigint;
  readonly unreserved: bigint;
  readonly hold: bigint;
}

/** Exact SQL numeric: per-attempt ceil, then sum; never an aggregate Number or cast. */
export async function readTotals(
  tx: Tx,
  operationId: string,
): Promise<OperationTotalsRead | undefined> {
  const result = await tx.execute<{
    cap: string;
    open: boolean;
    a: string;
    p: string;
    u: string;
  }>(sql`
    select t.cap::text as cap, t.open, t.a::text as a, t.p::text as p,
      (${UNRESERVED})::text as u
    from (
      select ${OPERATION_FACTS}
      from usage_operation o
      left join usage_attempt a on a.operation_id = o.id
      where o.id = ${operationId}::uuid
      group by o.id
    ) t`);
  const row = result.rows[0];
  if (row === undefined) {
    return undefined;
  }
  const pending = integerText(row.p);
  const unreserved = integerText(row.u);
  return {
    capMicrousd: integerText(row.cap),
    open: row.open,
    settled: integerText(row.a),
    pending,
    unreserved,
    hold: pending + unreserved,
  };
}

/* ---------- Rule projection ---------- */

export interface RuleProjection {
  readonly settledInWindow: bigint;
  readonly held: bigint;
}

const scopePredicate = (scope: ScopeRef): SQL => {
  switch (scope.kind) {
    case 'platform':
      return sql`true`;
    case 'account':
      return sql`o.account_id = ${scope.key}::uuid`;
    case 'story':
      return sql`o.story_id = ${scope.key}`;
  }
};

const SELECTOR_COLUMNS: Record<keyof SelectorFacts, string> = {
  capability: 'o.capability',
  routeId: 'o.route_id',
  providerId: 'o.provider_id',
  modelId: 'o.model_id',
  purpose: 'o.purpose',
};

const selectorPredicate = (selector: MoneyRule['selector']): SQL => {
  const parts = selectorEntries(selector).map(
    ([field, value]) => sql`${sql.raw(SELECTOR_COLUMNS[field])} = ${value}`,
  );
  return parts.length === 0 ? sql`true` : sql.join(parts, sql` and `);
};

const VILNIUS = sql`'Europe/Vilnius'`;

/** Window membership of an attempt's authorization time, against one sampled `now`. */
const windowPredicate = (
  window: MoneyRule['window'],
  now: string,
  column: SQL,
): SQL => {
  switch (window.kind) {
    case 'lifetime':
      return sql`true`;
    case 'local_day': {
      // Half-open local calendar day; the next midnight is one calendar day later
      // before conversion back, so DST days are 23 or 25 hours long.
      const day = sql`date_trunc('day', ${now}::timestamptz at time zone ${VILNIUS})`;
      return sql`${column} >= (${day} at time zone ${VILNIUS})
        and ${column} < ((${day} + interval '1 day') at time zone ${VILNIUS})`;
    }
    case 'anchored_duration': {
      const duration = sql`${window.durationSeconds}::numeric`;
      const index = sql`floor((extract(epoch from ${now}::timestamptz) - extract(epoch from ${window.anchor}::timestamptz)) / ${duration})`;
      const start = sql`(${window.anchor}::timestamptz + (${index} * ${duration})::float8 * interval '1 second')`;
      return sql`${column} >= ${start} and ${column} < ${start} + ${duration}::float8 * interval '1 second'`;
    }
    case 'rolling':
      return sql`${column} > ${now}::timestamptz - ${window.durationSeconds}::float8 * interval '1 second'
        and ${column} <= ${now}::timestamptz`;
  }
};

/**
 * Settled debit inside the rule window plus every matching operation's H once,
 * regardless of period. Empty sums are numeric 0, not unavailable facts; a failing
 * statement propagates and denies the admission (no partial result).
 */
export async function projectRule(
  tx: Tx,
  rule: MoneyRule,
  scope: ScopeRef,
  now: string,
  transport: LaneTransport,
): Promise<RuleProjection> {
  const match = sql`${scopePredicate(scope)} and ${selectorPredicate(rule.selector)}`;
  const laneTransport = sql`l.transport = ${transport}`;
  const inWindow = windowPredicate(
    rule.window,
    now,
    sql`a.dispatch_committed_at`,
  );
  const result = await tx.execute<{ settled: string; held: string }>(sql`
    select
      (select coalesce(sum(${SETTLED_CHARGE}), 0)::text
         from usage_attempt a
         join usage_operation o on o.id = a.operation_id
         join usage_lane l on l.id = o.lane_id
         where a.state = 'settled' and ${match} and ${inWindow} and ${laneTransport}) as settled,
      (select coalesce(sum(t.p + ${UNRESERVED}), 0)::text
         from (
           select ${OPERATION_FACTS}
           from usage_operation o
           join usage_lane l on l.id = o.lane_id
           left join usage_attempt a on a.operation_id = o.id
           where ${match} and ${laneTransport}
           group by o.id
         ) t) as held`);
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error('Rule projection returned no row');
  }
  return {
    settledInWindow: integerText(row.settled),
    held: integerText(row.held),
  };
}

/* ---------- Lane eligibility ---------- */

export type LaneRefusal =
  | 'lane_missing'
  | 'lane_not_synthetic'
  | 'lane_not_live_enabled'
  | 'lane_transport_mismatch'
  | 'live_price_digest_mismatch'
  | 'route_not_approved'
  | 'unresolved_effect'
  | 'unacknowledged_hold'
  | 'resume_required';

export interface LaneFacts {
  readonly transport: LaneTransport;
  readonly mode: string;
  readonly lastResumeRevision: bigint;
  readonly routeApprovals: unknown;
  readonly unresolvedEffect: boolean;
  readonly unacknowledgedHold: boolean;
  /** Highest hold revision of any hold observation of this lane, if any exist. */
  readonly maxHoldRevision: bigint | null;
}

export interface LaneAdmissionContext {
  readonly transport: LaneTransport;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly priceDigest: string;
}

/**
 * Pure decision over the sampled facts. Ordinary reserved attempts are not an
 * unresolved effect (only committed or uncertain ones are); an acknowledged hold
 * still needs a later explicit resume.
 */
export function decideLane(
  facts: LaneFacts,
  context: LaneAdmissionContext,
): LaneRefusal | undefined {
  if (context.transport !== facts.transport) {
    return 'lane_transport_mismatch';
  }
  if (facts.transport === 'scripted') {
    if (facts.mode !== 'synthetic_only') {
      return 'lane_not_synthetic';
    }
  } else if (facts.mode !== 'live_enabled') {
    return 'lane_not_live_enabled';
  }
  const approvals = routeApprovalsSchema.safeParse(facts.routeApprovals);
  if (!approvals.success) {
    return 'route_not_approved';
  }
  const approved = approvals.data.find(
    (entry) =>
      entry.routeId === context.routeId &&
      entry.routeVersion === context.routeVersion &&
      entry.providerId === context.providerId &&
      entry.modelId === context.modelId,
  );
  if (approved === undefined) {
    return 'route_not_approved';
  }
  if (facts.transport === 'live') {
    if (
      approved.priceDigest === undefined ||
      approved.priceDigest !== context.priceDigest
    ) {
      return 'live_price_digest_mismatch';
    }
  } else if (approved.priceDigest !== undefined) {
    return 'route_not_approved';
  }
  if (facts.unresolvedEffect) {
    return 'unresolved_effect';
  }
  if (facts.unacknowledgedHold) {
    return 'unacknowledged_hold';
  }
  if (isResumeRequired(facts.lastResumeRevision, facts.maxHoldRevision)) {
    return 'resume_required';
  }
  return undefined;
}

/** True when the lane already has an operation still open to new work. */
export async function laneHasOpenOperation(
  tx: Tx,
  laneId: string,
): Promise<boolean> {
  const result = await tx.execute<{ busy: boolean }>(sql`
    select exists (
      select 1 from usage_operation
      where lane_id = ${laneId}::uuid and closed_to_new_at is null
    ) as busy`);
  const row = result.rows[0];
  return row === undefined ? true : row.busy;
}

export type LaneHoldFacts = Pick<
  LaneFacts,
  'unresolvedEffect' | 'unacknowledgedHold' | 'maxHoldRevision'
>;

/** A hold recorded at or after the last resume needs another explicit resume. */
export const isResumeRequired = (
  lastResumeRevision: bigint,
  maxHoldRevision: bigint | null,
): boolean => maxHoldRevision !== null && lastResumeRevision <= maxHoldRevision;

/** What currently blocks one lane: unresolved sends and incident holds. */
export async function readLaneHoldFacts(
  tx: Tx,
  laneId: string,
): Promise<LaneHoldFacts> {
  const result = await tx.execute<{
    unresolved: boolean;
    unacked: boolean;
    max_hold: string | null;
  }>(sql`
    select
      exists (select 1 from usage_attempt a
        where a.lane_id = ${laneId}::uuid and a.state in ('dispatch_committed', 'uncertain')) as unresolved,
      exists (select 1 from usage_observation b
        join usage_attempt a on a.id = b.attempt_id
        where a.lane_id = ${laneId}::uuid and b.requires_hold
          and not exists (select 1 from usage_admin_action x
            where x.kind = 'acknowledge_incident' and x.incident_id = b.id)) as unacked,
      (select max(b.hold_lane_revision)::text from usage_observation b
        join usage_attempt a on a.id = b.attempt_id
        where a.lane_id = ${laneId}::uuid and b.requires_hold) as max_hold`);
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error('Lane facts returned no row');
  }
  return {
    unresolvedEffect: row.unresolved,
    unacknowledgedHold: row.unacked,
    maxHoldRevision: row.max_hold === null ? null : integerText(row.max_hold),
  };
}

export async function laneEligible(
  tx: Tx,
  laneId: string,
  context: LaneAdmissionContext,
): Promise<LaneRefusal | undefined> {
  const lane = await findLane(tx, laneId);
  if (lane === undefined) {
    return 'lane_missing';
  }
  return decideLane(
    {
      transport: lane.transport as LaneTransport,
      mode: lane.mode,
      lastResumeRevision: lane.lastResumeRevision,
      routeApprovals: lane.routeApprovals,
      ...(await readLaneHoldFacts(tx, laneId)),
    },
    context,
  );
}

/* ---------- Unresolved incidents ---------- */

/**
 * An unresolved hold observation of attempt `a` on lane `l`, optionally of one kind. It
 * is unresolved until it is acknowledged and the lane has resumed past its hold
 * revision. Exact over every observation row; inspection, publication clearance and
 * the expense read all decide by it.
 */
export const unresolvedIncident = (kind?: string): SQL => sql`exists (
  select 1 from usage_observation h
  where h.attempt_id = a.id and h.requires_hold
    ${kind === undefined ? sql`` : sql`and h.kind = ${kind}`}
    and (
      not exists (select 1 from usage_admin_action x
        where x.kind = 'acknowledge_incident' and x.incident_id = h.id)
      or l.last_resume_revision <= h.hold_lane_revision))`;

export interface AttemptHold {
  /** Some hold observation of the attempt is unresolved. */
  readonly held: boolean;
  /** Some unresolved hold observation of the attempt is a conflict. */
  readonly conflict: boolean;
}

/** Exact unresolved-incident facts of every attempt of one operation, by attempt id. */
export async function readAttemptHolds(
  tx: Tx,
  operationId: string,
): Promise<Map<string, AttemptHold>> {
  const result = await tx.execute<{
    id: string;
    held: boolean;
    conflict: boolean;
  }>(sql`
    select a.id, ${unresolvedIncident()} as held,
      ${unresolvedIncident('conflict')} as conflict
    from usage_attempt a
    join usage_lane l on l.id = a.lane_id
    where a.operation_id = ${operationId}::uuid`);
  return new Map(
    result.rows.map((row) => [
      row.id,
      { held: row.held, conflict: row.conflict },
    ]),
  );
}
