import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  checkRuleContinuity,
  firstFailingRule,
  mandatoryRuleGap,
  policyDigest,
  type RuleProjectionFacts,
  type ScopeRef,
} from './budgets.js';
import {
  findAccount,
  findLane,
  latestPolicy,
  projectRule,
  readLaneHoldFacts,
  readTrustedPolicy,
  sampleNow,
  type Db,
  type LaneRow,
  type Tx,
} from './db/queries.js';
import {
  usageAccount,
  usageAdminAction,
  usageLane,
  usageObservation,
  usagePolicyRevision,
} from './db/tables.js';
import { MAX_BIGINT, canonicalDecimal, parseDecimal } from './money.js';
import {
  adminCommandSchema,
  canonicalDigest,
  evidenceSchema,
  policyRulesSchema,
  quoteSchema,
  digestSchema,
  routeApprovalsSchema,
  type LaneTransport,
  type AdminCommand,
  type MoneyRule,
  type ScopeKind,
} from './schemas.js';
import {
  applyObservation,
  evidenceMatchesIdentity,
  holdReasonOf,
  loadAttemptContext,
  missingMetering,
  numericEqual,
  storedCorrelation,
  type AttemptContext,
  type HoldReason,
} from './settlement.js';
import {
  denied,
  Rollback,
  runTransaction,
  type CommitUnknown,
  type Conflict,
  type Refusal,
} from './composition/finance.js';

/*
 * Protected operator commands (T05). Private to the package: not a root export,
 * not an HTTP surface. Each command is one SQL-only transaction under the finance
 * lock that inserts its immutable action atomically with the mutation. An
 * operator can change control state and append evidence; it cannot authorize a
 * physical send, mint a permit, or alter an immutable amount or history.
 */

/* ---------- Authority seam ---------- */

export interface OperatorRequest {
  readonly operatorId: string;
  readonly kind: AdminCommand['kind'];
  readonly laneId: string | null;
  readonly commandId: string;
  readonly commandDigest: string;
  readonly evidenceDigest: string;
}

/**
 * Supplied only by trusted composition and run inside the finance transaction:
 * the actual protected-operator check, never a caller-provided boolean.
 */
export interface OperatorAuthority {
  authorize(
    tx: Tx,
    request: OperatorRequest,
  ): Promise<{ readonly ok: true } | { readonly ok: false }>;
}

export interface Recorded {
  readonly status: 'applied' | 'sameCommand';
  readonly actionId: string;
  readonly kind: AdminCommand['kind'];
  /** Resulting lane, account or policy revision, when the command has one. */
  readonly resultRevision: string | null;
  /** Reconcile only: the settlement helper recorded a sticky incident. */
  readonly incident?: boolean | undefined;
}

export type AdminResult = Recorded | Refusal | Conflict | CommitUnknown;

/* ---------- Pure decisions ---------- */

export { policyDigest };

export type PolicyRefusal =
  | 'rule_removed'
  | 'selector_changed'
  | 'window_changed'
  | 'mandatory_rule_missing';

/** A new revision keeps every earlier key's semantics and has the baseline caps. */
export function checkPolicyPublish(
  kind: ScopeKind,
  previous: readonly MoneyRule[] | undefined,
  next: readonly MoneyRule[],
): PolicyRefusal | undefined {
  if (previous !== undefined) {
    const continuity = checkRuleContinuity(previous, next);
    if (continuity !== undefined) {
      return continuity;
    }
  }
  return mandatoryRuleGap(kind, next) === undefined
    ? undefined
    : 'mandatory_rule_missing';
}

export type AckRefusal =
  | 'invoice_correction_unresolved'
  | 'finality_unresolved'
  | 'metering_unverified'
  | 'overrun_unbooked'
  | 'custody_incompatible';

/** Each hold is resolved only by evidence of its own reason; others are irrelevant. */
export function ackRefusal(facts: {
  readonly reason: HoldReason;
  readonly settled: boolean;
  readonly meteringVerified: boolean;
  readonly custodyCompatible: boolean;
  /** Stored-state fact: released attempt, clean release row, no contradictory sibling. */
  readonly releasedNoEffect?: boolean;
}): AckRefusal | undefined {
  switch (facts.reason) {
    case 'amount_conflict':
      return 'invoice_correction_unresolved';
    case 'not_final':
    case 'missing_effect_id':
    case 'malformed_evidence':
      return facts.settled ? undefined : 'finality_unresolved';
    case 'missing_metering':
      return facts.settled && facts.meteringVerified
        ? undefined
        : 'metering_unverified';
    case 'overrun':
      return facts.settled ? undefined : 'overrun_unbooked';
    case 'effect_conflict':
    case 'route_anomaly':
    case 'reported_conflict':
      return facts.settled && facts.custodyCompatible
        ? undefined
        : 'custody_incompatible';
    case 'state_mismatch':
      return (facts.settled || facts.releasedNoEffect === true) &&
        facts.custodyCompatible
        ? undefined
        : 'custody_incompatible';
  }
}

/** One stored observation row as the released-no-effect decision reads it. */
export interface StoredObservationFacts {
  readonly id: string;
  readonly kind: string;
  readonly requiresHold: boolean;
  readonly evidence: unknown;
}

export const SIBLING_SCAN_LIMIT = 1000;

/**
 * A `state_mismatch` on a released attempt is acknowledgeable only when custody
 * shows no effect: the stored release row is clean and no other no-hold observation
 * of the attempt carries an amount, effect id, final charge, conflict or bad evidence.
 * Holds and incident counts are never inputs. Fails closed at the scan limit.
 */
export function releasedNoEffectDecision(input: {
  readonly attemptState: string;
  readonly release: StoredObservationFacts | undefined;
  readonly siblings: readonly StoredObservationFacts[];
}): boolean {
  const { release, siblings } = input;
  if (input.attemptState !== 'released') {
    return false;
  }
  if (release === undefined) {
    return false;
  }
  if (release.kind !== 'release_reserved' || release.requiresHold) {
    return false;
  }
  const releaseEvidence = evidenceSchema.safeParse(release.evidence);
  if (
    !releaseEvidence.success ||
    releaseEvidence.data.amountLexeme !== null ||
    releaseEvidence.data.providerEffectId !== null
  ) {
    return false;
  }
  if (siblings.length >= SIBLING_SCAN_LIMIT) {
    return false;
  }
  for (const row of siblings) {
    if (row.id === release.id || row.requiresHold) {
      continue;
    }
    if (row.kind === 'final_charge' || row.kind === 'conflict') {
      return false;
    }
    const evidence = evidenceSchema.safeParse(row.evidence);
    if (
      !evidence.success ||
      evidence.data.amountLexeme !== null ||
      evidence.data.providerEffectId !== null
    ) {
      return false;
    }
  }
  return true;
}

export type ResumeRefusal =
  | 'unresolved_effect'
  | 'unacknowledged_hold'
  | 'no_approved_route'
  | 'platform_policy_missing'
  | 'rule_headroom'
  | 'revision_exhausted';

const legacyScriptedTransport = (
  transport: LaneTransport | undefined,
): LaneTransport => transport ?? 'scripted';

function routeApprovalsValid(
  transport: LaneTransport,
  raw: unknown,
): string | undefined {
  const parsed = routeApprovalsSchema.safeParse(raw);
  if (!parsed.success) {
    return 'route_approvals_invalid';
  }
  for (const entry of parsed.data) {
    if (transport === 'live') {
      if (
        entry.priceDigest === undefined ||
        !digestSchema.safeParse(entry.priceDigest).success
      ) {
        return 'live_approval_incomplete';
      }
    } else if (entry.priceDigest !== undefined) {
      return 'scripted_approval_shape';
    }
  }
  return undefined;
}

export function resumeRefusal(facts: {
  readonly revision: bigint;
  readonly unresolvedEffect: boolean;
  readonly unacknowledgedHold: boolean;
  readonly approvedRoutes: number;
  readonly platformPolicyComplete: boolean;
  readonly headroomOk: boolean;
}): ResumeRefusal | undefined {
  if (facts.revision >= MAX_BIGINT) {
    return 'revision_exhausted';
  }
  if (facts.unresolvedEffect) {
    return 'unresolved_effect';
  }
  if (facts.unacknowledgedHold) {
    return 'unacknowledged_hold';
  }
  if (facts.approvedRoutes === 0) {
    return 'no_approved_route';
  }
  if (!facts.platformPolicyComplete) {
    return 'platform_policy_missing';
  }
  return facts.headroomOk ? undefined : 'rule_headroom';
}

/* ---------- Helpers ---------- */

const uuidText = z.uuid();

async function findAction(tx: Tx, commandId: string) {
  const [row] = await tx
    .select()
    .from(usageAdminAction)
    .where(eq(usageAdminAction.id, commandId));
  return row;
}

type ActionInsert = typeof usageAdminAction.$inferInsert;

/** What every receipt records besides its own fields: the command digest and time. */
interface ActionStamp {
  readonly digest: string;
  readonly now: string;
}

function actionRow(
  command: AdminCommand,
  { digest, now }: ActionStamp,
  fields: Pick<ActionInsert, 'laneId'> & Partial<ActionInsert>,
): ActionInsert {
  return {
    id: command.commandId,
    kind: command.kind,
    operatorId: command.operatorId,
    commandDigest: digest,
    evidenceDigest: command.evidenceDigest,
    resolutionEvidence: {},
    reason: command.reason,
    createdAt: now,
    ...fields,
  };
}

/**
 * Platform policy complete and every latest platform and account rule non-negative
 * against the exact sampled projection. Bounded: more than 1000 scopes is a refusal.
 * Retained story rows are not read: nobody can publish a remedy for one, and a story
 * whose policy holds rules receives no new funding anyway.
 */
async function policyState(
  tx: Tx,
  laneId: string,
  now: string,
  transport: LaneTransport,
): Promise<{ platformComplete: boolean; headroomOk: boolean }> {
  const scopes = await tx.execute<{ scope_kind: ScopeKind; scope_key: string }>(
    sql`select distinct scope_kind, scope_key from usage_policy_revision
        where lane_id = ${laneId}::uuid and scope_kind <> 'story'
        order by scope_kind, scope_key limit 1001`,
  );
  if (scopes.rows.length > 1000) {
    return { platformComplete: true, headroomOk: false };
  }
  let platformComplete = false;
  const projections: RuleProjectionFacts[] = [];
  for (const row of scopes.rows) {
    const scope: ScopeRef = { kind: row.scope_kind, key: row.scope_key };
    // Only a policy whose rules match their stored digest can authorize resume.
    const policy = await readTrustedPolicy(tx, laneId, scope);
    if (policy.status !== 'trusted') {
      return { platformComplete, headroomOk: false };
    }
    if (scope.kind === 'platform') {
      platformComplete =
        mandatoryRuleGap('platform', policy.rules) === undefined;
    }
    for (const rule of policy.rules) {
      const projection = await projectRule(tx, rule, scope, now, transport);
      projections.push({
        scope,
        key: rule.key,
        limitMicrousd: BigInt(rule.limitMicrousd),
        settledInWindow: projection.settledInWindow,
        held: projection.held,
      });
    }
  }
  return {
    platformComplete,
    headroomOk: firstFailingRule(projections, 0n) === undefined,
  };
}

/** A later complete final receipt of the same amount verifies attributable metering. */
async function meteringVerified(
  tx: Tx,
  context: AttemptContext,
): Promise<boolean> {
  const quote = quoteSchema.safeParse(context.attempt.quoteEvidence);
  const actual = context.attempt.actualUsd;
  if (!quote.success || actual === null) {
    return false;
  }
  const rows = await tx
    .select({ evidence: usageObservation.evidence })
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.attemptId, context.attempt.id),
        eq(usageObservation.kind, 'final_charge'),
        eq(usageObservation.requiresHold, false),
      ),
    )
    .limit(1000);
  for (const row of rows) {
    const evidence = evidenceSchema.safeParse(row.evidence);
    if (!evidence.success || !evidence.data.final) {
      continue;
    }
    if (
      missingMetering(quote.data.nativeUnitMaxima, evidence.data.measurements)
        .length > 0
    ) {
      continue;
    }
    if (evidence.data.amountLexeme === null) {
      continue;
    }
    try {
      const amount = canonicalDecimal(parseDecimal(evidence.data.amountLexeme));
      if (await numericEqual(tx, actual, amount)) {
        return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

/** The attempt's stored identity and route still belong to its own lane. */
function custodyCompatible(context: AttemptContext): boolean {
  const { attempt, lane, operation } = context;
  const identityOk =
    attempt.effectIssuer === null ||
    (attempt.effectIssuer === lane.issuer &&
      attempt.billingNamespace === lane.billingNamespace);
  const approvals = routeApprovalsSchema.safeParse(lane.routeApprovals);
  const routeOk =
    approvals.success &&
    approvals.data.some(
      (route) =>
        route.routeId === operation.routeId &&
        route.routeVersion === operation.routeVersion &&
        route.providerId === operation.providerId &&
        route.modelId === operation.modelId,
    );
  return identityOk && routeOk;
}

const nextRevision = (current: bigint): bigint => {
  if (current >= MAX_BIGINT) {
    throw new Rollback(denied('revision_exhausted'));
  }
  return current + 1n;
};

/* ---------- Policy publication ---------- */

export interface PolicyPublication {
  readonly command: Extract<AdminCommand, { kind: 'publish_policy' }>;
  /** The scope's latest stored revision, read under the same finance lock. */
  readonly latest:
    { readonly revision: bigint; readonly rules: unknown } | undefined;
  /** Recorded on the receipt; the generic operator command records none. */
  readonly accountId: string | null;
  readonly resolutionEvidence: Readonly<Record<string, string>>;
  readonly now: string;
}

/**
 * Write one policy revision and its receipt inside the caller's finance
 * transaction. The caller has already authorized the command and checked the
 * scope. A refusal throws `Rollback`.
 *
 * The receipt is hand-written SQL on purpose: the allowance login has no INSERT on
 * `attempt_id` or `incident_id`, and a Drizzle insert builder names every column.
 */
export async function publishPolicyInTransaction(
  tx: Tx,
  publication: PolicyPublication,
): Promise<bigint> {
  const { command, latest, now } = publication;
  const latestRevision = latest?.revision ?? 0n;
  if (latestRevision !== BigInt(command.expectedRevision)) {
    throw new Rollback(denied('revision_mismatch'));
  }
  const previous =
    latest === undefined
      ? undefined
      : policyRulesSchema.safeParse(latest.rules);
  if (previous !== undefined && !previous.success) {
    throw new Rollback(denied('policy_integrity'));
  }
  const refusal = checkPolicyPublish(
    command.scopeKind,
    previous?.data,
    command.rules,
  );
  if (refusal !== undefined) {
    throw new Rollback(denied(refusal));
  }
  const revision = nextRevision(latestRevision);
  await tx.insert(usagePolicyRevision).values({
    laneId: command.laneId,
    scopeKind: command.scopeKind,
    scopeKey: command.scopeKey,
    revision,
    rules: command.rules,
    digest: policyDigest(
      command.scopeKind,
      command.scopeKey,
      revision,
      command.rules,
    ),
    actorId: command.operatorId,
    evidenceDigest: command.evidenceDigest,
    createdAt: now,
  });
  await tx.execute(sql`
    insert into ${usageAdminAction}
      (id, kind, operator_id, lane_id, account_id, scope_kind, scope_key,
       expected_revision, result_revision, command_digest, evidence_digest,
       resolution_evidence, reason, created_at)
    values
      (${command.commandId}::uuid, 'publish_policy', ${command.operatorId},
       ${command.laneId}::uuid, ${publication.accountId}::uuid,
       ${command.scopeKind}, ${command.scopeKey},
       ${latestRevision.toString()}::bigint, ${revision.toString()}::bigint,
       ${canonicalDigest(command)}, ${command.evidenceDigest},
       ${JSON.stringify(publication.resolutionEvidence)}::jsonb,
       ${command.reason}, ${now}::timestamptz)`);
  return revision;
}

/* ---------- Command execution ---------- */

type Command<K extends AdminCommand['kind']> = Extract<
  AdminCommand,
  { kind: K }
>;

const refuse = (reason: string): never => {
  throw new Rollback(denied(reason));
};

function applied(
  cmd: AdminCommand,
  resultRevision: bigint | null,
  incident?: boolean,
): Recorded {
  return {
    status: 'applied',
    actionId: cmd.commandId,
    kind: cmd.kind,
    resultRevision: resultRevision?.toString() ?? null,
    incident,
  };
}

/**
 * Execute one protected command. The command ID is looked up first under the
 * finance lock: the same canonical digest returns the recorded historical outcome
 * (also after later revisions or incidents), a different digest conflicts. After
 * `commitUnknown` resubmit the identical command; it replays only if its
 * predicates still hold and is never retried under another ID.
 */
export async function executeAdminCommand(
  db: Db,
  authority: OperatorAuthority,
  command: unknown,
): Promise<AdminResult> {
  const parsed = adminCommandSchema.safeParse(command);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const cmd = parsed.data;
  const digest = canonicalDigest(cmd);

  return runTransaction<Recorded>(db, async (tx) => {
    const stamp: ActionStamp = { digest, now: await sampleNow(tx) };

    const prior = await findAction(tx, cmd.commandId);
    if (prior !== undefined) {
      if (prior.commandDigest !== digest) {
        throw new Rollback({ status: 'conflict' });
      }
      return {
        status: 'sameCommand',
        actionId: prior.id,
        kind: cmd.kind,
        resultRevision: prior.resultRevision?.toString() ?? null,
      };
    }

    const authorized = await authority.authorize(tx, {
      operatorId: cmd.operatorId,
      kind: cmd.kind,
      laneId: 'laneId' in cmd ? cmd.laneId : null,
      commandId: cmd.commandId,
      commandDigest: digest,
      evidenceDigest: cmd.evidenceDigest,
    });
    if (!authorized.ok) {
      return refuse('operator_unauthorized');
    }

    return applyCommand(tx, cmd, stamp);
  });
}

/** One new command's own checks and writes, after replay and authorization. */
async function applyCommand(
  tx: Tx,
  cmd: AdminCommand,
  stamp: ActionStamp,
): Promise<Recorded> {
  // Every command but create_lane names an existing lane.
  if (cmd.kind === 'create_lane') {
    return createLane(tx, cmd, stamp);
  }
  const lane = (await findLane(tx, cmd.laneId)) ?? refuse('lane_missing');
  switch (cmd.kind) {
    case 'configure_lane':
      return configureLane(tx, cmd, stamp, lane);
    case 'create_account':
      return createAccount(tx, cmd, stamp);
    case 'control_account':
      return controlAccount(tx, cmd, stamp);
    case 'publish_policy':
      return publishPolicy(tx, cmd, stamp);
    case 'reconcile_attempt':
      return reconcileAttempt(tx, cmd, stamp);
    case 'acknowledge_incident':
      return acknowledgeIncident(tx, cmd, stamp, lane);
    case 'resume_lane':
      return resumeLane(tx, cmd, stamp, lane);
  }
}

/** At most one lane per transport, created disabled with no approved routes. */
async function createLane(
  tx: Tx,
  cmd: Command<'create_lane'>,
  stamp: ActionStamp,
): Promise<Recorded> {
  const { now } = stamp;
  // At most one lane per transport; created disabled with no approved routes.
  const transport = legacyScriptedTransport(cmd.transport);
  const sameTransport = await tx
    .select({ id: usageLane.id })
    .from(usageLane)
    .where(eq(usageLane.transport, transport))
    .limit(1);
  if (sameTransport.length > 0) {
    return refuse('lane_exists');
  }
  await tx.insert(usageLane).values({
    id: cmd.commandId,
    issuer: cmd.issuer,
    billingNamespace: cmd.billingNamespace,
    transport,
    mode: 'disabled',
    revision: 1n,
    lastResumeRevision: 0n,
    routeApprovals: [],
    changedAt: now,
  });
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: cmd.commandId,
      resultRevision: 1n,
    }),
  );
  return applied(cmd, 1n);
}

/** Replace approved routes and optionally disable; never enables. A live route change also disables until resume. */
async function configureLane(
  tx: Tx,
  cmd: Command<'configure_lane'>,
  stamp: ActionStamp,
  lane: LaneRow,
): Promise<Recorded> {
  const { now } = stamp;
  if (lane.revision !== BigInt(cmd.expectedRevision)) {
    return refuse('revision_mismatch');
  }
  const laneTransport = lane.transport as LaneTransport;
  const approvalRefusal = routeApprovalsValid(
    laneTransport,
    cmd.routeApprovals,
  );
  if (approvalRefusal !== undefined) {
    return refuse(approvalRefusal);
  }
  const revision = nextRevision(lane.revision);
  const approvalsChanged =
    canonicalDigest(cmd.routeApprovals) !==
    canonicalDigest(lane.routeApprovals);
  let mode = cmd.disable ? 'disabled' : lane.mode;
  // Live route binding changes require an explicit later resume.
  if (laneTransport === 'live' && approvalsChanged) {
    mode = 'disabled';
  }
  // Approved routes are replaced and the lane may be disabled, never enabled.
  await updateLaneAtRevision(tx, lane, {
    routeApprovals: cmd.routeApprovals,
    mode,
    revision,
    changedAt: now,
  });
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: lane.id,
      expectedRevision: lane.revision,
      resultRevision: revision,
    }),
  );
  return applied(cmd, revision);
}

/** A payer account, created disabled (fail closed); attribution is immutable afterwards. */
async function createAccount(
  tx: Tx,
  cmd: Command<'create_account'>,
  stamp: ActionStamp,
): Promise<Recorded> {
  const { now } = stamp;
  const [taken] = await tx
    .select({ id: usageAccount.id })
    .from(usageAccount)
    .where(eq(usageAccount.accountKey, cmd.accountKey));
  if (taken !== undefined) {
    return refuse('account_exists');
  }
  // Created disabled (fail closed); attribution is immutable afterwards.
  await tx.insert(usageAccount).values({
    id: cmd.commandId,
    accountKey: cmd.accountKey,
    ownerUserId: cmd.ownerUserId,
    enabled: false,
    revision: 1n,
    createdAt: now,
  });
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: cmd.laneId,
      accountId: cmd.commandId,
      resultRevision: 1n,
    }),
  );
  return applied(cmd, 1n);
}

/** Enable or disable one payer account at its expected revision. */
async function controlAccount(
  tx: Tx,
  cmd: Command<'control_account'>,
  stamp: ActionStamp,
): Promise<Recorded> {
  const account = await findAccount(tx, cmd.accountId);
  if (account === undefined) {
    return refuse('account_missing');
  }
  if (account.revision !== BigInt(cmd.expectedRevision)) {
    return refuse('revision_mismatch');
  }
  const revision = nextRevision(account.revision);
  const moved = await tx
    .update(usageAccount)
    .set({ enabled: cmd.enabled, revision })
    .where(
      and(
        eq(usageAccount.id, account.id),
        eq(usageAccount.revision, account.revision),
      ),
    )
    .returning({ id: usageAccount.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: cmd.laneId,
      accountId: account.id,
      expectedRevision: account.revision,
      resultRevision: revision,
    }),
  );
  return applied(cmd, revision);
}

/** Operator policy publication for the platform or one account scope. */
async function publishPolicy(
  tx: Tx,
  cmd: Command<'publish_policy'>,
  stamp: ActionStamp,
): Promise<Recorded> {
  const { now } = stamp;
  // A recorded story publication still replays above; no new one is accepted.
  if (cmd.scopeKind === 'story') {
    return refuse('story_policy_retired');
  }
  const scope: ScopeRef = { kind: cmd.scopeKind, key: cmd.scopeKey };
  if (
    (scope.kind === 'platform' && scope.key !== 'platform') ||
    (scope.kind === 'account' && !uuidText.safeParse(scope.key).success)
  ) {
    return refuse('invalid_input');
  }
  if (
    scope.kind === 'account' &&
    (await findAccount(tx, scope.key)) === undefined
  ) {
    return refuse('account_missing');
  }
  const revision = await publishPolicyInTransaction(tx, {
    command: cmd,
    latest: await latestPolicy(tx, cmd.laneId, scope),
    accountId: null,
    resolutionEvidence: {},
    now,
  });
  return applied(cmd, revision);
}

/** A protected operator observation, applied through the runtime settlement path. */
async function reconcileAttempt(
  tx: Tx,
  cmd: Command<'reconcile_attempt'>,
  stamp: ActionStamp,
): Promise<Recorded> {
  const { now } = stamp;
  const context = await loadAttemptContext(tx, cmd.attemptId);
  if (context?.lane.id !== cmd.laneId) {
    return refuse('attempt_missing');
  }
  const { observation } = cmd;
  if (
    observation.source !== 'operator' ||
    observation.actorId !== cmd.operatorId ||
    observation.requiresHold ||
    !evidenceMatchesIdentity(
      observation.evidence,
      storedCorrelation(context.operation, context.lane, context.attempt),
    )
  ) {
    return refuse('invalid_input');
  }
  // Same SQL-only helper as the runtime path, inside this one transaction.
  const outcome = await applyObservation(tx, context, observation, now);
  if (outcome.status === 'denied') {
    throw new Rollback(outcome);
  }
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: context.lane.id,
      attemptId: context.attempt.id,
      resolutionEvidence: {
        outcome: outcome.status,
        observationId: outcome.observationId,
      },
    }),
  );
  return applied(cmd, null, outcome.status === 'conflict');
}

/** Acknowledge one hold on evidence for its own reason; other incidents are irrelevant. */
async function acknowledgeIncident(
  tx: Tx,
  cmd: Command<'acknowledge_incident'>,
  stamp: ActionStamp,
  lane: LaneRow,
): Promise<Recorded> {
  if (lane.revision !== BigInt(cmd.expectedRevision)) {
    return refuse('revision_mismatch');
  }
  const context = await loadAttemptContext(tx, cmd.attemptId);
  if (context?.lane.id !== lane.id) {
    return refuse('attempt_missing');
  }
  const reason = await unacknowledgedHoldReason(tx, cmd);
  const settled = context.attempt.state === 'settled';
  const releaseObservationId =
    reason === 'state_mismatch'
      ? await releasedNoEffectProof(tx, context)
      : undefined;
  const refusal = ackRefusal({
    reason,
    settled,
    meteringVerified:
      reason === 'missing_metering' && settled
        ? await meteringVerified(tx, context)
        : false,
    custodyCompatible: custodyCompatible(context),
    releasedNoEffect: releaseObservationId !== undefined,
  });
  if (refusal !== undefined) {
    return refuse(refusal);
  }
  // Append-only: no expense, revision or mode change; no other incident matters.
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: lane.id,
      attemptId: cmd.attemptId,
      incidentId: cmd.incidentId,
      expectedRevision: lane.revision,
      resolutionEvidence: {
        reason,
        state: context.attempt.state,
        ...(releaseObservationId === undefined ? {} : { releaseObservationId }),
      },
    }),
  );
  return applied(cmd, null);
}

/** Re-enable a held lane when nothing is unresolved, routes are approved and every rule has headroom. */
async function resumeLane(
  tx: Tx,
  cmd: Command<'resume_lane'>,
  stamp: ActionStamp,
  lane: LaneRow,
): Promise<Recorded> {
  const { now } = stamp;
  if (lane.revision !== BigInt(cmd.expectedRevision)) {
    return refuse('revision_mismatch');
  }
  const laneTransport = lane.transport as LaneTransport;
  const requestedTransport = legacyScriptedTransport(cmd.transport);
  if (requestedTransport !== laneTransport) {
    return refuse('transport_mismatch');
  }
  const approvalRefusal = routeApprovalsValid(
    laneTransport,
    lane.routeApprovals,
  );
  if (approvalRefusal !== undefined) {
    return refuse(approvalRefusal);
  }
  const exposure = await readLaneHoldFacts(tx, lane.id);
  const policy = await policyState(tx, lane.id, now, laneTransport);
  const approvals = routeApprovalsSchema.safeParse(lane.routeApprovals);
  const refusal = resumeRefusal({
    revision: lane.revision,
    unresolvedEffect: exposure.unresolvedEffect,
    unacknowledgedHold: exposure.unacknowledgedHold,
    approvedRoutes: approvals.success ? approvals.data.length : 0,
    platformPolicyComplete: policy.platformComplete,
    headroomOk: policy.headroomOk,
  });
  if (refusal !== undefined) {
    return refuse(refusal);
  }
  const revision = nextRevision(lane.revision);
  const enabledMode =
    laneTransport === 'live' ? 'live_enabled' : 'synthetic_only';
  // The fence moves to the new revision; any later hold records a higher one.
  await updateLaneAtRevision(tx, lane, {
    mode: enabledMode,
    revision,
    lastResumeRevision: revision,
    changedAt: now,
  });
  await tx.insert(usageAdminAction).values(
    actionRow(cmd, stamp, {
      laneId: lane.id,
      expectedRevision: lane.revision,
      resultRevision: revision,
    }),
  );
  return applied(cmd, revision);
}

/**
 * The classified reason of the exact hold being acknowledged. A missing or
 * unclassified hold refuses; one that already has an acknowledgement conflicts.
 */
async function unacknowledgedHoldReason(
  tx: Tx,
  cmd: Command<'acknowledge_incident'>,
): Promise<HoldReason> {
  const [incident] = await tx
    .select()
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.id, cmd.incidentId),
        eq(usageObservation.attemptId, cmd.attemptId),
      ),
    );
  if (!incident?.requiresHold) {
    return refuse('incident_missing');
  }
  const reason = holdReasonOf(incident.evidence);
  if (reason === undefined) {
    return refuse('incident_unclassified');
  }
  const [competing] = await tx
    .select({ id: usageAdminAction.id })
    .from(usageAdminAction)
    .where(
      and(
        eq(usageAdminAction.kind, 'acknowledge_incident'),
        eq(usageAdminAction.incidentId, cmd.incidentId),
      ),
    );
  if (competing !== undefined) {
    throw new Rollback({ status: 'conflict' });
  }
  return reason;
}

/**
 * The release observation proving that a released attempt had no effect, or
 * undefined when its stored custody does not prove it (`releasedNoEffectDecision`).
 */
async function releasedNoEffectProof(
  tx: Tx,
  { attempt }: AttemptContext,
): Promise<string | undefined> {
  const releaseObservationId = attempt.releaseObservationId;
  if (attempt.state !== 'released' || releaseObservationId === null) {
    return undefined;
  }
  const [release] = await tx
    .select()
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.id, releaseObservationId),
        eq(usageObservation.attemptId, attempt.id),
      ),
    );
  const siblings = await tx
    .select()
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.attemptId, attempt.id),
        eq(usageObservation.requiresHold, false),
        ne(usageObservation.id, releaseObservationId),
      ),
    )
    .limit(SIBLING_SCAN_LIMIT);
  return releasedNoEffectDecision({
    attemptState: attempt.state,
    release,
    siblings,
  })
    ? releaseObservationId
    : undefined;
}

/** Move a lane from the revision that was read; a concurrent move conflicts. */
async function updateLaneAtRevision(
  tx: Tx,
  lane: LaneRow,
  values: Partial<typeof usageLane.$inferInsert>,
): Promise<void> {
  const moved = await tx
    .update(usageLane)
    .set(values)
    .where(
      and(eq(usageLane.id, lane.id), eq(usageLane.revision, lane.revision)),
    )
    .returning({ id: usageLane.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }
}
