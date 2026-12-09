import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { policyDigest } from '../budgets.js';
import { readTotals, type Tx } from '../db/queries.js';
import { dispositionOf, operationDisposition } from '../operations.js';
import {
  policyRulesSchema,
  scopeRevisionVectorSchema,
  textId,
  type FinancialDisposition,
} from '../schemas.js';

/** Server-built scope: every field must match the stored operation exactly. */
const expenseScopeSchema = z.strictObject({
  operationId: z.uuid(),
  taskNamespace: textId,
  taskId: textId,
  storyId: textId,
  purpose: textId,
  capability: textId,
  actorId: textId,
  beneficiaryUserId: textId,
});
export type ExpenseScope = z.infer<typeof expenseScopeSchema>;

export const EXPENSE_PAGE_ROWS = 50;

type AttemptState =
  'reserved' | 'dispatch_committed' | 'uncertain' | 'settled' | 'released';

/** Final-observation token metering for one unit; counts cover every attempt. */
export interface TokenCoverage {
  readonly measured: number;
  readonly known: number;
  readonly unknown: number;
  readonly notFinal: number;
}

export interface ExpenseSummary {
  readonly transport: 'scripted' | 'live';
  readonly closedToNew: boolean;
  readonly disposition: FinancialDisposition;
  readonly held: boolean;
  readonly capMicrousd: string;
  /** Exact sum of `actual_usd` over settled attempts, plain decimal. */
  readonly bookedUsd: string;
  readonly settledMicrousd: string;
  readonly pendingMicrousd: string;
  readonly unreservedMicrousd: string;
  readonly holdMicrousd: string;
  readonly attemptCount: number;
  readonly states: Readonly<Record<AttemptState, number>>;
  readonly inputTokens: TokenCoverage;
  readonly outputTokens: TokenCoverage;
  /** Sponsored-lifetime limit pinned at admission; never a balance. */
  readonly allowance:
    | { readonly status: 'limit'; readonly limitMicrousd: string }
    | { readonly status: 'not-recorded' }
    | { readonly status: 'corrupt' };
}

export interface ExpenseRow {
  /** Internal Usage attempt id; Story Play joins it to its step and never returns it. */
  readonly usageAttemptId: string;
  readonly ordinal: number;
  readonly logicalAttemptId: string;
  readonly physicalDispatchKey: string;
  readonly state: string;
  readonly disposition: FinancialDisposition;
  readonly held: boolean;
  readonly reservedMicrousd: string;
  readonly actualUsd: string | null;
  /** Null until the attempt has a final observation. */
  readonly final: {
    readonly source: 'guard' | 'operator' | 'runtime';
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
  } | null;
}

export type OperationExpense =
  | { readonly status: 'unavailable' }
  | { readonly status: 'corrupt' }
  /** Scope matched, but `after` is beyond the operation's admitted dispatch bound. */
  | { readonly status: 'invalid-after' }
  | {
      readonly status: 'ok';
      readonly summary: ExpenseSummary;
      readonly rows: readonly ExpenseRow[];
      /** Last row's ordinal when more rows follow, else null. */
      readonly next: number | null;
    };

const ALLOWANCE_RULE_KEY = 'sponsored-lifetime';
const TOKEN_COUNT = /^(?:0|[1-9]\d{0,9})$/;
const MAX_TOKEN_COUNT = 2_147_483_647;
const MAX_ATTEMPTS = 1000;

const measurementsSchema = z.array(
  z.looseObject({
    state: z.string(),
    name: z.string(),
    value: z.string().optional(),
  }),
);

/** One known canonical count within bounds, else null (same rule as Story Play's step facts). */
export function tokenCountOf(
  measurements: z.infer<typeof measurementsSchema>,
  name: 'input_tokens' | 'output_tokens',
): number | null {
  const [only, ...more] = measurements.filter((item) => item.name === name);
  const value = only?.value ?? '';
  if (
    only?.state !== 'known' ||
    more.length > 0 ||
    !TOKEN_COUNT.test(value) ||
    Number(value) > MAX_TOKEN_COUNT
  ) {
    return null;
  }
  return Number(value);
}

/** Coverage over every attempt: a null count is `notFinal` when there is no final row, else `unknown`. */
export function tokenCoverage(
  counts: readonly { readonly final: boolean; readonly count: number | null }[],
): TokenCoverage {
  let measured = 0;
  let known = 0;
  let unknown = 0;
  let notFinal = 0;
  for (const { final, count } of counts) {
    if (!final) {
      notFinal += 1;
    } else if (count === null) {
      unknown += 1;
    } else {
      known += 1;
      measured += count;
    }
  }
  return { measured, known, unknown, notFinal };
}

const coverageOf = (
  rows: readonly ExpenseRow[],
  key: 'inputTokens' | 'outputTokens',
) =>
  tokenCoverage(
    rows.map((row) => ({
      final: row.final !== null,
      count: row.final?.[key] ?? null,
    })),
  );

/** Every account pin admitted with the operation; null when the stored vector is malformed. */
export function accountPins(scopeRevisions: unknown) {
  const vector = scopeRevisionVectorSchema.safeParse(scopeRevisions);
  return vector.success
    ? vector.data.filter((pin) => pin.scopeKind === 'account')
    : null;
}

/** The admitted sponsored-lifetime limit from the exact pinned policy revision. */
export function allowanceOf(
  accountId: string,
  pins: ReturnType<typeof accountPins>,
  policy: { rules: unknown; digest: string; revision: string } | undefined,
): ExpenseSummary['allowance'] {
  if (pins === null) {
    return { status: 'corrupt' };
  }
  const [pin] = pins;
  if (pin === undefined) {
    return { status: 'not-recorded' };
  }
  const rules = policyRulesSchema.safeParse(policy?.rules);
  if (
    pins.length > 1 ||
    pin.scopeKey !== accountId ||
    policy === undefined ||
    !rules.success ||
    policy.revision !== pin.revision ||
    policy.digest !== pin.digest ||
    policyDigest('account', accountId, BigInt(pin.revision), rules.data) !==
      pin.digest
  ) {
    return { status: 'corrupt' };
  }
  const rule = rules.data.find((item) => item.key === ALLOWANCE_RULE_KEY);
  if (rule === undefined) {
    return { status: 'not-recorded' };
  }
  return rule.selector !== undefined || rule.window.kind !== 'lifetime'
    ? { status: 'corrupt' }
    : { status: 'limit', limitMicrousd: rule.limitMicrousd };
}

/**
 * True when an unresolved hold observation of this attempt (optionally of one kind) exists.
 * This is incidentUnresolved / listIncidents in SQL, because listIncidents caps at 5000;
 * change it together with them.
 */
const unresolvedHold = (kind?: string) => sql`exists (
  select 1 from usage_observation h
  where h.attempt_id = a.id and h.requires_hold
    ${kind === undefined ? sql`` : sql`and h.kind = ${kind}`}
    and (
      not exists (select 1 from usage_admin_action x
        where x.kind = 'acknowledge_incident' and x.incident_id = h.id)
      or l.last_resume_revision <= h.hold_lane_revision))`;

interface OperationFacts extends Record<string, unknown> {
  id: string;
  account_id: string;
  lane_id: string;
  closed: boolean;
  max_dispatches: number;
  scope_revisions: unknown;
  transport: 'scripted' | 'live';
}

interface AttemptFacts extends Record<string, unknown> {
  id: string;
  ordinal: number;
  logical_attempt_id: string;
  physical_dispatch_key: string;
  state: AttemptState;
  reserved: string;
  actual_usd: string | null;
  final_id: string | null;
  obs_kind: string | null;
  obs_source: 'guard' | 'operator' | 'runtime' | null;
  obs_final: unknown;
  obs_measurements: unknown;
  conflict: boolean;
  held: boolean;
}

/** T03c: read-only selected-operation expense inside the caller's repeatable-read snapshot. */
export async function readOperationExpense(
  tx: Tx,
  scope: ExpenseScope,
  after = 0,
): Promise<OperationExpense> {
  const parsedScope = expenseScopeSchema.safeParse(scope);
  if (!parsedScope.success || !Number.isSafeInteger(after) || after < 0) {
    return { status: 'unavailable' };
  }
  // Scope-exact: the stored account must belong to the actor; the stored lane gives the transport.
  const found = await tx.execute<OperationFacts>(sql`
    select o.id, o.account_id, o.lane_id, (o.closed_to_new_at is not null) as closed,
      o.max_physical_dispatches as max_dispatches, o.scope_revisions,
      l.transport
    from usage_operation o
    join usage_account ac on ac.id = o.account_id and ac.owner_user_id = ${scope.actorId}
    join usage_lane l on l.id = o.lane_id
    where o.id = ${scope.operationId}::uuid
      and o.task_namespace = ${scope.taskNamespace} and o.task_id = ${scope.taskId}
      and o.story_id = ${scope.storyId} and o.purpose = ${scope.purpose}
      and o.capability = ${scope.capability} and o.actor_id = ${scope.actorId}
      and o.beneficiary_user_id = ${scope.beneficiaryUserId}`);
  const operation = found.rows[0];
  if (operation === undefined) {
    return { status: 'unavailable' };
  }
  if (after > operation.max_dispatches) {
    return { status: 'invalid-after' };
  }

  const attempts = await tx.execute<AttemptFacts>(sql`
    select a.id, a.ordinal, a.logical_attempt_id, a.physical_dispatch_key, a.state,
      a.reserved_microusd::text as reserved, a.actual_usd::text as actual_usd,
      a.final_observation_id as final_id,
      f.kind as obs_kind, f.source as obs_source,
      f.evidence -> 'final' as obs_final, f.evidence -> 'measurements' as obs_measurements,
      ${unresolvedHold('conflict')} as conflict, ${unresolvedHold()} as held
    from usage_attempt a
    join usage_lane l on l.id = a.lane_id
    left join usage_observation f on f.attempt_id = a.id and f.id = a.final_observation_id
    where a.operation_id = ${operation.id}::uuid
    order by a.ordinal
    limit ${MAX_ATTEMPTS + 1}`);
  if (attempts.rows.length > operation.max_dispatches) {
    return { status: 'corrupt' };
  }

  const booked = await tx.execute<{ booked: string }>(sql`
    select coalesce(sum(actual_usd), 0)::text as booked
    from usage_attempt where operation_id = ${operation.id}::uuid and state = 'settled'`);
  const totals = await readTotals(tx, operation.id);
  const bookedUsd = booked.rows[0]?.booked;
  if (totals === undefined || bookedUsd === undefined) {
    return { status: 'corrupt' };
  }

  const rows: ExpenseRow[] = [];
  const states: Record<AttemptState, number> = {
    reserved: 0,
    dispatch_committed: 0,
    uncertain: 0,
    settled: 0,
    released: 0,
  };
  for (const item of attempts.rows) {
    const measurements = measurementsSchema.safeParse(item.obs_measurements);
    if (
      item.state === 'settled' &&
      (item.actual_usd === null ||
        item.obs_kind !== 'final_charge' ||
        item.obs_final !== true ||
        !measurements.success)
    ) {
      return { status: 'corrupt' };
    }
    const counts = measurements.success ? measurements.data : [];
    states[item.state] += 1;
    rows.push({
      usageAttemptId: item.id,
      ordinal: item.ordinal,
      logicalAttemptId: item.logical_attempt_id,
      physicalDispatchKey: item.physical_dispatch_key,
      state: item.state,
      disposition: dispositionOf({
        state: item.state,
        conflict: item.conflict,
        unresolvedIncident: item.held,
      }),
      held: item.held,
      reservedMicrousd: item.reserved,
      actualUsd: item.state === 'settled' ? item.actual_usd : null,
      final:
        item.final_id !== null && item.obs_source !== null
          ? {
              source: item.obs_source,
              inputTokens: tokenCountOf(counts, 'input_tokens'),
              outputTokens: tokenCountOf(counts, 'output_tokens'),
            }
          : null,
    });
  }

  const pins = accountPins(operation.scope_revisions);
  const pin = pins?.length === 1 ? pins[0] : undefined;
  const policy =
    pin === undefined
      ? undefined
      : (
          await tx.execute<{
            revision: string;
            rules: unknown;
            digest: string;
          }>(sql`
            select revision::text as revision, rules, digest from usage_policy_revision
            where lane_id = ${operation.lane_id}::uuid
              and scope_kind = 'account' and scope_key = ${operation.account_id}
              and revision = ${pin.revision}::bigint`)
        ).rows[0];

  const start = rows.findIndex((row) => row.ordinal > after);
  const page = start < 0 ? [] : rows.slice(start, start + EXPENSE_PAGE_ROWS);
  const last = page.at(-1);
  return {
    status: 'ok',
    summary: {
      transport: operation.transport,
      closedToNew: operation.closed,
      disposition: operationDisposition(
        rows.map((row) => row.disposition),
        operation.closed,
      ),
      held: rows.some((row) => row.held),
      capMicrousd: totals.capMicrousd.toString(),
      bookedUsd,
      settledMicrousd: totals.settled.toString(),
      pendingMicrousd: totals.pending.toString(),
      unreservedMicrousd: totals.unreserved.toString(),
      holdMicrousd: totals.hold.toString(),
      attemptCount: rows.length,
      states,
      inputTokens: coverageOf(rows, 'inputTokens'),
      outputTokens: coverageOf(rows, 'outputTokens'),
      allowance: allowanceOf(operation.account_id, pins, policy),
    },
    rows: page,
    next:
      last !== undefined && start + page.length < rows.length
        ? last.ordinal
        : null,
  };
}
