import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';

/*
 * Provider-expense custody schema (seven relations). Domain transitions,
 * cross-row conservation and evidence validation belong to the owning code under
 * the finance lock; the CHECKs here only constrain shape, bounds and state.
 * Every foreign key is RESTRICT. Composite referenced UNIQUE constraints are
 * declared on the referenced tables so they precede the foreign keys.
 */

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const id = () => uuid('id').primaryKey();
const revision = (name: string) => bigint(name, { mode: 'bigint' });

/** Opaque exact text of 1..max UTF-8 bytes. */
const textBytes = (column: string, max: number) =>
  sql`octet_length(${sql.raw(column)}) between 1 and ${sql.raw(String(max))}`;
const hex64 = (column: string) => sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

export const usageLane = pgTable(
  'usage_lane',
  {
    id: id(),
    issuer: text('issuer').notNull(),
    billingNamespace: text('billing_namespace').notNull(),
    transport: text('transport').notNull(),
    mode: text('mode').notNull(),
    revision: revision('revision').notNull(),
    lastResumeRevision: revision('last_resume_revision').notNull(),
    routeApprovals: jsonb('route_approvals').notNull(),
    changedAt: ts('changed_at').notNull(),
  },
  (t) => [
    unique('usage_lane_issuer_namespace_unique').on(
      t.issuer,
      t.billingNamespace,
    ),
    check('usage_lane_issuer_check', textBytes('issuer', 256)),
    check('usage_lane_namespace_check', textBytes('billing_namespace', 256)),
    check(
      'usage_lane_transport_check',
      inList('transport', ['scripted', 'live']),
    ),
    check(
      'usage_lane_mode_check',
      inList('mode', ['disabled', 'synthetic_only', 'live_enabled']),
    ),
    check(
      'usage_lane_transport_mode_check',
      sql`(${t.transport} = 'scripted' and ${t.mode} in ('disabled', 'synthetic_only'))
        or (${t.transport} = 'live' and ${t.mode} in ('disabled', 'live_enabled'))`,
    ),
    check('usage_lane_revision_check', sql`${t.revision} > 0`),
    check(
      'usage_lane_resume_revision_check',
      sql`${t.lastResumeRevision} >= 0 and ${t.lastResumeRevision} <= ${t.revision}`,
    ),
  ],
);

export const usageAccount = pgTable(
  'usage_account',
  {
    id: id(),
    accountKey: text('account_key').notNull(),
    ownerUserId: text('owner_user_id').notNull(),
    enabled: boolean('enabled').notNull(),
    revision: revision('revision').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    unique('usage_account_account_key_unique').on(t.accountKey),
    check('usage_account_key_check', textBytes('account_key', 256)),
    check('usage_account_owner_check', textBytes('owner_user_id', 256)),
    check('usage_account_revision_check', sql`${t.revision} > 0`),
  ],
);

export const usagePolicyRevision = pgTable(
  'usage_policy_revision',
  {
    laneId: uuid('lane_id').notNull(),
    scopeKind: text('scope_kind').notNull(),
    scopeKey: text('scope_key').notNull(),
    revision: revision('revision').notNull(),
    rules: jsonb('rules').notNull(),
    digest: text('digest').notNull(),
    actorId: text('actor_id').notNull(),
    evidenceDigest: text('evidence_digest').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'usage_policy_revision_pk',
      columns: [t.laneId, t.scopeKind, t.scopeKey, t.revision],
    }),
    foreignKey({
      name: 'usage_policy_revision_lane_fk',
      columns: [t.laneId],
      foreignColumns: [usageLane.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'usage_policy_revision_scope_kind_check',
      inList('scope_kind', ['platform', 'account', 'story']),
    ),
    check('usage_policy_revision_scope_key_check', textBytes('scope_key', 256)),
    check(
      'usage_policy_revision_platform_key_check',
      sql`${t.scopeKind} <> 'platform' or ${t.scopeKey} = 'platform'`,
    ),
    check(
      'usage_policy_revision_account_key_check',
      sql`${t.scopeKind} <> 'account' or ${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`,
    ),
    check('usage_policy_revision_revision_check', sql`${t.revision} > 0`),
    check('usage_policy_revision_digest_check', hex64('digest')),
    check('usage_policy_revision_actor_check', textBytes('actor_id', 256)),
    check(
      'usage_policy_revision_evidence_digest_check',
      hex64('evidence_digest'),
    ),
  ],
);

export const usageOperation = pgTable(
  'usage_operation',
  {
    id: id(),
    taskNamespace: text('task_namespace').notNull(),
    taskId: text('task_id').notNull(),
    accountId: uuid('account_id').notNull(),
    laneId: uuid('lane_id').notNull(),
    actorId: text('actor_id').notNull(),
    beneficiaryUserId: text('beneficiary_user_id').notNull(),
    purpose: text('purpose').notNull(),
    storyId: text('story_id'),
    capability: text('capability').notNull(),
    routeId: text('route_id').notNull(),
    routeVersion: text('route_version').notNull(),
    providerId: text('provider_id').notNull(),
    modelId: text('model_id').notNull(),
    priceDigest: text('price_digest').notNull(),
    admissionDigest: text('admission_digest').notNull(),
    scopeRevisions: jsonb('scope_revisions').notNull(),
    executionBinding: jsonb('execution_binding').notNull(),
    capMicrousd: bigint('cap_microusd', { mode: 'bigint' }).notNull(),
    maxPhysicalDispatches: integer('max_physical_dispatches').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').notNull(),
    closedToNewAt: ts('closed_to_new_at'),
    closeReason: text('close_reason'),
    closeDigest: text('close_digest'),
    /** Write-once Durable Run binding; all five columns are null or all are set. */
    runBindingVersion: smallint('run_binding_version'),
    runNamespace: text('run_namespace'),
    runWorkflowId: text('run_workflow_id'),
    runId: text('run_id'),
    runBoundAt: ts('run_bound_at'),
    livePermissionId: uuid('live_permission_id'),
    livePermissionDigest: text('live_permission_digest'),
    liveMissionKey: text('live_mission_key'),
  },
  (t) => [
    unique('usage_operation_task_unique').on(t.taskNamespace, t.taskId),
    unique('usage_operation_id_lane_unique').on(t.id, t.laneId),
    foreignKey({
      name: 'usage_operation_account_fk',
      columns: [t.accountId],
      foreignColumns: [usageAccount.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_operation_lane_fk',
      columns: [t.laneId],
      foreignColumns: [usageLane.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('usage_operation_open_scope_idx').on(
      t.accountId,
      t.storyId,
      t.laneId,
      t.closedToNewAt,
    ),
    check(
      'usage_operation_task_namespace_check',
      textBytes('task_namespace', 128),
    ),
    check('usage_operation_task_id_check', textBytes('task_id', 256)),
    check('usage_operation_actor_check', textBytes('actor_id', 256)),
    check(
      'usage_operation_beneficiary_check',
      textBytes('beneficiary_user_id', 256),
    ),
    check('usage_operation_purpose_check', textBytes('purpose', 128)),
    check(
      'usage_operation_story_check',
      sql`${t.storyId} is null or octet_length(${t.storyId}) between 1 and 256`,
    ),
    check('usage_operation_capability_check', textBytes('capability', 128)),
    check('usage_operation_route_id_check', textBytes('route_id', 256)),
    check(
      'usage_operation_route_version_check',
      textBytes('route_version', 256),
    ),
    check('usage_operation_provider_check', textBytes('provider_id', 256)),
    check('usage_operation_model_check', textBytes('model_id', 256)),
    check('usage_operation_price_digest_check', hex64('price_digest')),
    check('usage_operation_admission_digest_check', hex64('admission_digest')),
    check('usage_operation_cap_check', sql`${t.capMicrousd} > 0`),
    check(
      'usage_operation_max_dispatches_check',
      sql`${t.maxPhysicalDispatches} between 1 and 1000`,
    ),
    check('usage_operation_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      'usage_operation_close_shape_check',
      sql`(${t.closedToNewAt} is null and ${t.closeReason} is null and ${t.closeDigest} is null)
        or (${t.closedToNewAt} is not null and ${t.closeReason} is not null and ${t.closeDigest} is not null)`,
    ),
    check(
      'usage_operation_run_binding_shape_check',
      sql`(${t.runBindingVersion} is null and ${t.runNamespace} is null and ${t.runWorkflowId} is null and ${t.runId} is null and ${t.runBoundAt} is null)
        or (${t.runBindingVersion} = 1 and ${t.runBoundAt} is not null
          and ${t.runNamespace} is not null and octet_length(${t.runNamespace}) between 1 and 256
          and ${t.runWorkflowId} is not null and octet_length(${t.runWorkflowId}) between 1 and 256
          and ${t.runId} is not null and octet_length(${t.runId}) between 1 and 256)`,
    ),
    check(
      'usage_operation_close_reason_check',
      sql`${t.closeReason} is null or octet_length(${t.closeReason}) between 1 and 1024`,
    ),
    check(
      'usage_operation_close_digest_check',
      sql`${t.closeDigest} is null or ${t.closeDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'usage_operation_live_permission_digest_check',
      sql`${t.livePermissionDigest} is null or ${t.livePermissionDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'usage_operation_live_mission_key_check',
      sql`${t.liveMissionKey} is null or octet_length(${t.liveMissionKey}) between 1 and 128`,
    ),
    check(
      'usage_operation_live_permission_shape_check',
      sql`(${t.livePermissionId} is null and ${t.livePermissionDigest} is null and ${t.liveMissionKey} is null)
        or (${t.livePermissionId} is not null and ${t.livePermissionDigest} is not null and ${t.liveMissionKey} is not null)`,
    ),
    uniqueIndex('usage_operation_live_permission_purpose_unique')
      .on(t.livePermissionId, t.purpose)
      .where(sql`${t.livePermissionId} is not null`),
  ],
);

const ATTEMPT_STATES = [
  'reserved',
  'dispatch_committed',
  'uncertain',
  'settled',
  'released',
] as const;

export const usageAttempt = pgTable(
  'usage_attempt',
  {
    id: id(),
    operationId: uuid('operation_id').notNull(),
    laneId: uuid('lane_id').notNull(),
    logicalAttemptId: text('logical_attempt_id').notNull(),
    physicalDispatchKey: text('physical_dispatch_key').notNull(),
    executionBinding: jsonb('execution_binding').notNull(),
    wireDigest: text('wire_digest').notNull(),
    quoteDigest: text('quote_digest').notNull(),
    quoteEvidence: jsonb('quote_evidence').notNull(),
    reservedMicrousd: bigint('reserved_microusd', { mode: 'bigint' }).notNull(),
    ordinal: integer('ordinal').notNull(),
    createdAt: ts('created_at').notNull(),
    quoteExpiresAt: ts('quote_expires_at').notNull(),
    permitExpiresAt: ts('permit_expires_at'),
    dispatchCommittedAt: ts('dispatch_committed_at'),
    state: text('state').notNull(),
    effectIssuer: text('effect_issuer'),
    billingNamespace: text('billing_namespace'),
    providerEffectId: text('provider_effect_id'),
    actualUsd: numeric('actual_usd'),
    finalObservationId: uuid('final_observation_id'),
    releaseObservationId: uuid('release_observation_id'),
    finalizedAt: ts('finalized_at'),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('usage_attempt_operation_ordinal_unique').on(
      t.operationId,
      t.ordinal,
    ),
    unique('usage_attempt_operation_physical_key_unique').on(
      t.operationId,
      t.physicalDispatchKey,
    ),
    foreignKey({
      name: 'usage_attempt_operation_lane_fk',
      columns: [t.operationId, t.laneId],
      foreignColumns: [usageOperation.id, usageOperation.laneId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_attempt_final_observation_fk',
      columns: [t.id, t.finalObservationId],
      foreignColumns: [usageObservation.attemptId, usageObservation.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_attempt_release_observation_fk',
      columns: [t.id, t.releaseObservationId],
      foreignColumns: [usageObservation.attemptId, usageObservation.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('usage_attempt_effect_unique')
      .on(t.effectIssuer, t.billingNamespace, t.providerEffectId)
      .where(sql`${t.providerEffectId} is not null`),
    uniqueIndex('usage_attempt_lane_possibly_sent_unique')
      .on(t.laneId)
      .where(sql`${t.state} in ('dispatch_committed', 'uncertain')`),
    index('usage_attempt_operation_idx').on(t.operationId),
    index('usage_attempt_settled_idx')
      .on(t.dispatchCommittedAt, t.operationId)
      .where(sql`${t.state} = 'settled'`),
    index('usage_attempt_unresolved_idx')
      .on(t.state, t.dispatchCommittedAt)
      .where(sql`${t.state} in ('dispatch_committed', 'uncertain')`),
    check(
      'usage_attempt_logical_id_check',
      textBytes('logical_attempt_id', 256),
    ),
    check(
      'usage_attempt_physical_key_check',
      textBytes('physical_dispatch_key', 256),
    ),
    check('usage_attempt_wire_digest_check', hex64('wire_digest')),
    check('usage_attempt_quote_digest_check', hex64('quote_digest')),
    check('usage_attempt_reserved_check', sql`${t.reservedMicrousd} > 0`),
    check('usage_attempt_ordinal_check', sql`${t.ordinal} > 0`),
    check('usage_attempt_state_check', inList('state', ATTEMPT_STATES)),
    check(
      'usage_attempt_effect_shape_check',
      sql`(${t.effectIssuer} is null and ${t.billingNamespace} is null and ${t.providerEffectId} is null)
        or (${t.effectIssuer} is not null and ${t.billingNamespace} is not null and ${t.providerEffectId} is not null)`,
    ),
    check(
      'usage_attempt_effect_text_check',
      sql`${t.effectIssuer} is null
        or (octet_length(${t.effectIssuer}) between 1 and 256
          and octet_length(${t.billingNamespace}) between 1 and 256
          and octet_length(${t.providerEffectId}) between 1 and 256)`,
    ),
    check(
      'usage_attempt_actual_usd_check',
      sql`${t.actualUsd} is null
        or (${t.actualUsd} >= 0 and ${t.actualUsd} < 1e50::numeric and scale(${t.actualUsd}) <= 50)`,
    ),
    check(
      'usage_attempt_state_shape_check',
      sql`(
        ${t.state} = 'reserved'
        and ${t.dispatchCommittedAt} is null and ${t.permitExpiresAt} is null
        and ${t.finalizedAt} is null and ${t.actualUsd} is null
        and ${t.finalObservationId} is null and ${t.releaseObservationId} is null
        and ${t.providerEffectId} is null
      ) or (
        ${t.state} in ('dispatch_committed', 'uncertain')
        and ${t.dispatchCommittedAt} is not null and ${t.permitExpiresAt} is not null
        and ${t.finalizedAt} is null and ${t.actualUsd} is null
        and ${t.finalObservationId} is null and ${t.releaseObservationId} is null
      ) or (
        ${t.state} = 'settled'
        and ${t.dispatchCommittedAt} is not null and ${t.permitExpiresAt} is not null
        and ${t.finalizedAt} is not null and ${t.actualUsd} is not null
        and ${t.finalObservationId} is not null and ${t.releaseObservationId} is null
      ) or (
        ${t.state} = 'released'
        and ${t.dispatchCommittedAt} is null and ${t.permitExpiresAt} is null
        and ${t.actualUsd} is null and ${t.finalObservationId} is null
        and ${t.releaseObservationId} is not null and ${t.finalizedAt} is not null
        and ${t.providerEffectId} is null
      )`,
    ),
  ],
);

export const usageObservation = pgTable(
  'usage_observation',
  {
    id: id(),
    attemptId: uuid('attempt_id').notNull(),
    kind: text('kind').notNull(),
    evidence: jsonb('evidence').notNull(),
    digest: text('digest').notNull(),
    actorId: text('actor_id').notNull(),
    source: text('source').notNull(),
    observedAt: ts('observed_at').notNull(),
    requiresHold: boolean('requires_hold').notNull(),
    holdLaneRevision: revision('hold_lane_revision'),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('usage_observation_attempt_digest_unique').on(t.attemptId, t.digest),
    unique('usage_observation_attempt_id_unique').on(t.attemptId, t.id),
    foreignKey({
      name: 'usage_observation_attempt_fk',
      columns: [t.attemptId],
      foreignColumns: [usageAttempt.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'usage_observation_kind_check',
      inList('kind', [
        'partial',
        'final_charge',
        'uncertain',
        'conflict',
        'known_noncharge',
        'verified_pre_send_abort',
        'release_reserved',
      ]),
    ),
    check(
      'usage_observation_source_check',
      inList('source', ['guard', 'operator', 'runtime']),
    ),
    check('usage_observation_digest_check', hex64('digest')),
    check('usage_observation_actor_check', textBytes('actor_id', 256)),
    check(
      'usage_observation_hold_check',
      sql`(${t.requiresHold} and ${t.holdLaneRevision} is not null and ${t.holdLaneRevision} > 0)
        or (not ${t.requiresHold} and ${t.holdLaneRevision} is null)`,
    ),
  ],
);

export const usageAdminAction = pgTable(
  'usage_admin_action',
  {
    id: id(),
    kind: text('kind').notNull(),
    operatorId: text('operator_id').notNull(),
    laneId: uuid('lane_id').notNull(),
    accountId: uuid('account_id'),
    attemptId: uuid('attempt_id'),
    incidentId: uuid('incident_id'),
    scopeKind: text('scope_kind'),
    scopeKey: text('scope_key'),
    expectedRevision: revision('expected_revision'),
    resultRevision: revision('result_revision'),
    commandDigest: text('command_digest').notNull(),
    evidenceDigest: text('evidence_digest').notNull(),
    resolutionEvidence: jsonb('resolution_evidence').notNull(),
    reason: text('reason').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'usage_admin_action_lane_fk',
      columns: [t.laneId],
      foreignColumns: [usageLane.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_admin_action_account_fk',
      columns: [t.accountId],
      foreignColumns: [usageAccount.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_admin_action_attempt_fk',
      columns: [t.attemptId],
      foreignColumns: [usageAttempt.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_admin_action_incident_fk',
      columns: [t.attemptId, t.incidentId],
      foreignColumns: [usageObservation.attemptId, usageObservation.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'usage_admin_action_policy_fk',
      columns: [t.laneId, t.scopeKind, t.scopeKey, t.resultRevision],
      foreignColumns: [
        usagePolicyRevision.laneId,
        usagePolicyRevision.scopeKind,
        usagePolicyRevision.scopeKey,
        usagePolicyRevision.revision,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    uniqueIndex('usage_admin_action_incident_ack_unique')
      .on(t.incidentId)
      .where(sql`${t.kind} = 'acknowledge_incident'`),
    check(
      'usage_admin_action_kind_check',
      inList('kind', [
        'create_lane',
        'configure_lane',
        'create_account',
        'control_account',
        'publish_policy',
        'reconcile_attempt',
        'acknowledge_incident',
        'resume_lane',
      ]),
    ),
    check('usage_admin_action_operator_check', textBytes('operator_id', 256)),
    check('usage_admin_action_command_digest_check', hex64('command_digest')),
    check('usage_admin_action_evidence_digest_check', hex64('evidence_digest')),
    check(
      'usage_admin_action_reason_check',
      sql`octet_length(${t.reason}) between 1 and 1024`,
    ),
    check(
      'usage_admin_action_revision_check',
      sql`(${t.expectedRevision} is null or ${t.expectedRevision} >= 0)
        and (${t.resultRevision} is null or ${t.resultRevision} > 0)`,
    ),
    check(
      'usage_admin_action_scope_check',
      sql`(${t.scopeKind} is null) = (${t.scopeKey} is null)
        and (${t.scopeKind} is null or ${t.scopeKind} in ('platform', 'account', 'story'))
        and (${t.kind} = 'publish_policy') = (${t.scopeKind} is not null)`,
    ),
    check(
      'usage_admin_action_target_check',
      sql`case ${t.kind}
        when 'create_lane' then ${t.accountId} is null and ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.resultRevision} is not null
        when 'configure_lane' then ${t.accountId} is null and ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.expectedRevision} is not null and ${t.resultRevision} is not null
        when 'create_account' then ${t.accountId} is not null and ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.resultRevision} is not null
        when 'control_account' then ${t.accountId} is not null and ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.expectedRevision} is not null and ${t.resultRevision} is not null
        when 'publish_policy' then ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.expectedRevision} is not null and ${t.resultRevision} is not null
        when 'reconcile_attempt' then ${t.accountId} is null and ${t.attemptId} is not null and ${t.incidentId} is null
        when 'acknowledge_incident' then ${t.accountId} is null and ${t.attemptId} is not null and ${t.incidentId} is not null
        when 'resume_lane' then ${t.accountId} is null and ${t.attemptId} is null and ${t.incidentId} is null
          and ${t.expectedRevision} is not null and ${t.resultRevision} is not null
        else false end`,
    ),
  ],
);
