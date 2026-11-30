"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferenceGrantBinding = exports.usageBudgetScopeCurrent = exports.usageBudgetScopeRevision = exports.inferencePaidLane = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const pg_core_1 = require("drizzle-orm/pg-core");
const storyteller_1 = require("@offscreen/story-persistence/storyteller");
const stories_1 = require("@offscreen/story-persistence/stories");
exports.inferencePaidLane = (0, pg_core_1.pgTable)('inference_paid_lane', {
    id: (0, pg_core_1.text)('id').primaryKey(),
    mode: (0, pg_core_1.text)('mode')
        .notNull()
        .default('disabled')
        .$type(),
    revision: (0, pg_core_1.integer)('revision').notNull().default(1),
    stopped: (0, pg_core_1.boolean)('stopped').notNull().default(true),
    activationReceipt: (0, pg_core_1.jsonb)('activation_receipt').$type(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', {
        withTimezone: true,
        precision: 3,
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
}, (t) => [
    (0, pg_core_1.check)('inference_paid_lane_id', (0, drizzle_orm_1.sql) `${t.id} = 'primary'`),
    (0, pg_core_1.check)('inference_paid_lane_mode', (0, drizzle_orm_1.sql) `${t.mode} IN ('disabled', 'legacy-retained', 'new-exclusive')`),
    (0, pg_core_1.check)('inference_paid_lane_revision', (0, drizzle_orm_1.sql) `${t.revision} BETWEEN 1 AND 1000000`),
    (0, pg_core_1.check)('inference_paid_lane_activation_receipt', (0, drizzle_orm_1.sql) `${t.activationReceipt} IS NULL OR jsonb_typeof(${t.activationReceipt}) = 'object'`),
    (0, pg_core_1.check)('inference_paid_lane_new_exclusive_receipt', (0, drizzle_orm_1.sql) `${t.mode} <> 'new-exclusive' OR ${t.activationReceipt} IS NOT NULL`),
]);
exports.usageBudgetScopeRevision = (0, pg_core_1.pgTable)('usage_budget_scope_revision', {
    scope: (0, pg_core_1.text)('scope')
        .notNull()
        .$type(),
    scopeKey: (0, pg_core_1.text)('scope_key').notNull(),
    revision: (0, pg_core_1.integer)('revision').notNull(),
    snapshot: (0, pg_core_1.jsonb)('snapshot').notNull().$type(),
    snapshotHash: (0, pg_core_1.text)('snapshot_hash').notNull(),
    effectiveAt: (0, pg_core_1.timestamp)('effective_at', {
        withTimezone: true,
        precision: 3,
    }).notNull(),
    operatorRole: (0, pg_core_1.text)('operator_role').notNull(),
    publicationReceipt: (0, pg_core_1.jsonb)('publication_receipt').notNull().$type(),
}, (t) => [
    (0, pg_core_1.primaryKey)({
        name: 'usage_budget_scope_revision_pkey',
        columns: [t.scope, t.scopeKey, t.revision],
    }),
    (0, pg_core_1.check)('usage_budget_scope_revision_scope', (0, drizzle_orm_1.sql) `${t.scope} IN ('platform', 'account', 'story')`),
    (0, pg_core_1.check)('usage_budget_scope_revision_revision', (0, drizzle_orm_1.sql) `${t.revision} BETWEEN 1 AND 1000000`),
    (0, pg_core_1.check)('usage_budget_scope_revision_scope_key', (0, drizzle_orm_1.sql) `
        (
          (${t.scope} = 'platform' AND ${t.scopeKey} = 'platform')
          OR (
            ${t.scope} IN ('account', 'story')
            AND ${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      `),
    (0, pg_core_1.check)('usage_budget_scope_revision_snapshot_hash', (0, drizzle_orm_1.sql) `${t.snapshotHash} ~ '^[a-f0-9]{64}$'`),
    (0, pg_core_1.check)('usage_budget_scope_revision_snapshot', (0, drizzle_orm_1.sql) `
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
      `),
    (0, pg_core_1.check)('usage_budget_scope_revision_operator_role', (0, drizzle_orm_1.sql) `char_length(${t.operatorRole}) BETWEEN 1 AND 200`),
    (0, pg_core_1.check)('usage_budget_scope_revision_publication_receipt', (0, drizzle_orm_1.sql) `jsonb_typeof(${t.publicationReceipt}) = 'object'`),
]);
exports.usageBudgetScopeCurrent = (0, pg_core_1.pgTable)('usage_budget_scope_current', {
    scope: (0, pg_core_1.text)('scope')
        .notNull()
        .$type(),
    scopeKey: (0, pg_core_1.text)('scope_key').notNull(),
    revision: (0, pg_core_1.integer)('revision').notNull(),
}, (t) => [
    (0, pg_core_1.primaryKey)({
        name: 'usage_budget_scope_current_pkey',
        columns: [t.scope, t.scopeKey],
    }),
    (0, pg_core_1.foreignKey)({
        name: 'usage_budget_scope_current_revision_fk',
        columns: [t.scope, t.scopeKey, t.revision],
        foreignColumns: [
            exports.usageBudgetScopeRevision.scope,
            exports.usageBudgetScopeRevision.scopeKey,
            exports.usageBudgetScopeRevision.revision,
        ],
    }).onDelete('restrict'),
    (0, pg_core_1.check)('usage_budget_scope_current_scope', (0, drizzle_orm_1.sql) `${t.scope} IN ('platform', 'account', 'story')`),
    (0, pg_core_1.check)('usage_budget_scope_current_revision', (0, drizzle_orm_1.sql) `${t.revision} BETWEEN 1 AND 1000000`),
    (0, pg_core_1.check)('usage_budget_scope_current_scope_key', (0, drizzle_orm_1.sql) `
        (
          (${t.scope} = 'platform' AND ${t.scopeKey} = 'platform')
          OR (
            ${t.scope} IN ('account', 'story')
            AND ${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )
        )
      `),
]);
exports.inferenceGrantBinding = (0, pg_core_1.pgTable)('inference_grant_binding', {
    operationId: (0, pg_core_1.uuid)('operation_id').primaryKey(),
    grantId: (0, pg_core_1.uuid)('grant_id')
        .notNull()
        .references(() => storyteller_1.storytellerCurrentOwnerGrant.id, {
        onDelete: 'restrict',
    }),
    grantRevision: (0, pg_core_1.integer)('grant_revision').notNull(),
    ownerId: (0, pg_core_1.text)('owner_id').notNull(),
    accountId: (0, pg_core_1.uuid)('account_id')
        .notNull()
        .references(() => storyteller_1.storytellerFunding.id, { onDelete: 'restrict' }),
    runId: (0, pg_core_1.uuid)('run_id').notNull(),
    purpose: (0, pg_core_1.text)('purpose').notNull(),
    routeId: (0, pg_core_1.text)('route_id').notNull(),
    recipeId: (0, pg_core_1.text)('recipe_id')
        .notNull()
        .$type(),
    storyId: (0, pg_core_1.uuid)('story_id').references(() => stories_1.story.id, {
        onDelete: 'restrict',
    }),
    expiresAt: (0, pg_core_1.timestamp)('expires_at', {
        withTimezone: true,
        precision: 3,
    }).notNull(),
    approvalIdentity: (0, pg_core_1.text)('approval_identity').notNull(),
    approvalHash: (0, pg_core_1.text)('approval_hash').notNull(),
    createdAt: (0, pg_core_1.timestamp)('created_at', {
        withTimezone: true,
        precision: 3,
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
}, (t) => [
    (0, pg_core_1.unique)('inference_grant_binding_grant_id_key').on(t.grantId),
    (0, pg_core_1.foreignKey)({
        name: 'inference_grant_binding_run_account_fk',
        columns: [t.runId, t.accountId],
        foreignColumns: [storyteller_1.storytellerRun.id, storyteller_1.storytellerRun.accountId],
    }).onDelete('restrict'),
    (0, pg_core_1.check)('inference_grant_binding_grant_revision', (0, drizzle_orm_1.sql) `${t.grantRevision} BETWEEN 1 AND 1000000`),
    (0, pg_core_1.check)('inference_grant_binding_purpose', (0, drizzle_orm_1.sql) `${t.purpose} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`),
    (0, pg_core_1.check)('inference_grant_binding_route_id', (0, drizzle_orm_1.sql) `${t.routeId} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`),
    (0, pg_core_1.check)('inference_grant_binding_recipe_id', (0, drizzle_orm_1.sql) `${t.recipeId} IN ('direct.v1', 'read-then-result.v1')`),
    (0, pg_core_1.check)('inference_grant_binding_approval_identity', (0, drizzle_orm_1.sql) `char_length(${t.approvalIdentity}) BETWEEN 1 AND 200`),
    (0, pg_core_1.check)('inference_grant_binding_approval_hash', (0, drizzle_orm_1.sql) `${t.approvalHash} ~ '^[a-f0-9]{64}$'`),
]);
