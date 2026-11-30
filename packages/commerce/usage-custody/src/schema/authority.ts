import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  check,
  foreignKey,
  primaryKey,
  unique,
} from 'drizzle-orm/pg-core';
import {
  storytellerCurrentOwnerGrant,
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import { story } from '@offscreen/story-persistence/stories';

export const inferencePaidLane = pgTable(
  'inference_paid_lane',
  {
    id: text('id').primaryKey(),
    mode: text('mode')
      .notNull()
      .default('disabled')
      .$type<'disabled' | 'legacy-retained' | 'new-exclusive'>(),
    revision: integer('revision').notNull().default(1),
    stopped: boolean('stopped').notNull().default(true),
    activationReceipt: jsonb('activation_receipt').$type<unknown>(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    check('inference_paid_lane_id', sql`${t.id} = 'primary'`),
    check(
      'inference_paid_lane_mode',
      sql`${t.mode} IN ('disabled', 'legacy-retained', 'new-exclusive')`,
    ),
    check(
      'inference_paid_lane_revision',
      sql`${t.revision} BETWEEN 1 AND 1000000`,
    ),
    check(
      'inference_paid_lane_activation_receipt',
      sql`${t.activationReceipt} IS NULL OR jsonb_typeof(${t.activationReceipt}) = 'object'`,
    ),
    check(
      'inference_paid_lane_new_exclusive_receipt',
      sql`${t.mode} <> 'new-exclusive' OR ${t.activationReceipt} IS NOT NULL`,
    ),
  ],
);

export const usageBudgetScopeRevision = pgTable(
  'usage_budget_scope_revision',
  {
    scope: text('scope')
      .notNull()
      .$type<'platform' | 'account' | 'story'>(),
    scopeKey: text('scope_key').notNull(),
    revision: integer('revision').notNull(),
    snapshot: jsonb('snapshot').notNull().$type<unknown>(),
    snapshotHash: text('snapshot_hash').notNull(),
    effectiveAt: timestamp('effective_at', {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    operatorRole: text('operator_role').notNull(),
    publicationReceipt: jsonb('publication_receipt').notNull().$type<unknown>(),
  },
  (t) => [
    primaryKey({
      name: 'usage_budget_scope_revision_pkey',
      columns: [t.scope, t.scopeKey, t.revision],
    }),
    check(
      'usage_budget_scope_revision_scope',
      sql`${t.scope} IN ('platform', 'account', 'story')`,
    ),
    check(
      'usage_budget_scope_revision_revision',
      sql`${t.revision} BETWEEN 1 AND 1000000`,
    ),
    check(
      'usage_budget_scope_revision_scope_key',
      sql`
        (
          (${t.scope} = 'platform' AND ${t.scopeKey} = 'platform')
          OR (
            ${t.scope} IN ('account', 'story')
            AND ${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      `,
    ),
    check(
      'usage_budget_scope_revision_snapshot_hash',
      sql`${t.snapshotHash} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      'usage_budget_scope_revision_snapshot',
      sql`
        jsonb_typeof(${t.snapshot}) = 'object'
        AND ${t.snapshot} ? 'schemaVersion'
        AND ${t.snapshot}->>'schemaVersion' = '1'
        AND ${t.snapshot} ? 'scope'
        AND ${t.snapshot}->>'scope' = ${t.scope}
        AND ${t.snapshot} ? 'scopeKey'
        AND ${t.snapshot}->>'scopeKey' = ${t.scopeKey}
        AND ${t.snapshot} ? 'revision'
        AND (${t.snapshot}->>'revision')::integer = ${t.revision}
        AND ${t.snapshot} ? 'definitions'
        AND jsonb_typeof(${t.snapshot}->'definitions') = 'array'
        AND jsonb_array_length(${t.snapshot}->'definitions') <= 20
        AND ${t.snapshot} ? 'retired'
        AND jsonb_typeof(${t.snapshot}->'retired') = 'array'
        AND jsonb_array_length(${t.snapshot}->'retired') <= 100
      `,
    ),
    check(
      'usage_budget_scope_revision_operator_role',
      sql`char_length(${t.operatorRole}) BETWEEN 1 AND 200`,
    ),
    check(
      'usage_budget_scope_revision_publication_receipt',
      sql`jsonb_typeof(${t.publicationReceipt}) = 'object'`,
    ),
  ],
);

export const usageBudgetScopeCurrent = pgTable(
  'usage_budget_scope_current',
  {
    scope: text('scope')
      .notNull()
      .$type<'platform' | 'account' | 'story'>(),
    scopeKey: text('scope_key').notNull(),
    revision: integer('revision').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'usage_budget_scope_current_pkey',
      columns: [t.scope, t.scopeKey],
    }),
    foreignKey({
      name: 'usage_budget_scope_current_revision_fk',
      columns: [t.scope, t.scopeKey, t.revision],
      foreignColumns: [
        usageBudgetScopeRevision.scope,
        usageBudgetScopeRevision.scopeKey,
        usageBudgetScopeRevision.revision,
      ],
    }).onDelete('restrict'),
    check(
      'usage_budget_scope_current_scope',
      sql`${t.scope} IN ('platform', 'account', 'story')`,
    ),
    check(
      'usage_budget_scope_current_revision',
      sql`${t.revision} BETWEEN 1 AND 1000000`,
    ),
    check(
      'usage_budget_scope_current_scope_key',
      sql`
        (
          (${t.scope} = 'platform' AND ${t.scopeKey} = 'platform')
          OR (
            ${t.scope} IN ('account', 'story')
            AND ${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      `,
    ),
  ],
);

export const inferenceGrantBinding = pgTable(
  'inference_grant_binding',
  {
    operationId: uuid('operation_id').primaryKey(),
    grantId: uuid('grant_id')
      .notNull()
      .references(() => storytellerCurrentOwnerGrant.id, {
        onDelete: 'restrict',
      }),
    grantRevision: integer('grant_revision').notNull(),
    ownerId: text('owner_id').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => storytellerFunding.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    purpose: text('purpose').notNull(),
    routeId: text('route_id').notNull(),
    recipeId: text('recipe_id')
      .notNull()
      .$type<'direct.v1' | 'read-then-result.v1'>(),
    storyId: uuid('story_id').references(() => story.id, {
      onDelete: 'restrict',
    }),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    approvalIdentity: text('approval_identity').notNull(),
    approvalHash: text('approval_hash').notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    unique('inference_grant_binding_grant_id_key').on(t.grantId),
    foreignKey({
      name: 'inference_grant_binding_run_account_fk',
      columns: [t.runId, t.accountId],
      foreignColumns: [storytellerRun.id, storytellerRun.accountId],
    }).onDelete('restrict'),
    check(
      'inference_grant_binding_grant_revision',
      sql`${t.grantRevision} BETWEEN 1 AND 1000000`,
    ),
    check(
      'inference_grant_binding_purpose',
      sql`${t.purpose} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`,
    ),
    check(
      'inference_grant_binding_route_id',
      sql`${t.routeId} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`,
    ),
    check(
      'inference_grant_binding_recipe_id',
      sql`${t.recipeId} IN ('direct.v1', 'read-then-result.v1')`,
    ),
    check(
      'inference_grant_binding_approval_identity',
      sql`char_length(${t.approvalIdentity}) BETWEEN 1 AND 200`,
    ),
    check(
      'inference_grant_binding_approval_hash',
      sql`${t.approvalHash} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);