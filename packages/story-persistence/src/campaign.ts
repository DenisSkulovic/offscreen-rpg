import {
  pgTable,
  uuid,
  integer,
  jsonb,
  text,
  bigint,
  bigserial,
  timestamp,
  boolean,
  primaryKey,
  unique,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { story, storyPassage } from './stories';
import { user } from '@offscreen/identity-persistence/auth';
import { generation } from './generations';

export const campaign = pgTable('campaign', {
  storyId: uuid('story_id')
    .primaryKey()
    .references(() => story.id, { onDelete: 'cascade' }),
  settingsRevision: integer('settings_revision').notNull(),
  locked: integer('locked').notNull().default(0),
  character: jsonb('character').$type<unknown>(),
  storyFacts: jsonb('story_facts').notNull().default([]).$type<unknown>(),
  activityOccurrences: jsonb('activity_occurrences')
    .notNull()
    .default([])
    .$type<unknown>(),
  acceptedActivityPlan: jsonb('accepted_activity_plan').$type<unknown>(),
  content: jsonb('content').$type<unknown>(),
  location: text('location'),
  gameSecond: bigint('game_second', { mode: 'number' }).notNull(),
  clock: jsonb('clock').notNull().$type<unknown>(),
  clockAnchorAt: timestamp('clock_anchor_at', {
    withTimezone: true,
    precision: 3,
  }).notNull(),
  clockPace: jsonb('clock_pace').notNull().$type<unknown>(),
  // Independently owned domain reasons freeze the campaign clock. Activity
  // pause/encounter state remains separate and cannot clear these holds.
  holds: jsonb('holds').notNull().default([]).$type<unknown>(),
  offer: jsonb('offer').$type<unknown>(),
  situationAuthorization: jsonb('situation_authorization')
    .notNull()
    .$type<unknown>(),
  activeActivityId: uuid('active_activity_id'),
  activeActionOperationId: uuid('active_action_operation_id'),
  worldConditions: jsonb('world_conditions')
    .notNull()
    .default([])
    .$type<unknown>(),
});
export const worldObligation = pgTable(
  'world_obligation',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    definition: jsonb('definition').notNull().$type<unknown>(),
    dueGameSecond: bigint('due_game_second', { mode: 'number' }).notNull(),
    state: text('state').notNull().default('pending'),
    firedAtGameSecond: bigint('fired_at_game_second', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('world_obligation_story_source_revision').on(
      t.storyId,
      t.id,
      t.revision,
    ),
    check(
      'world_obligation_state',
      sql`${t.state} in ('pending', 'fired', 'cancelled')`,
    ),
    check('world_obligation_due_game_second', sql`${t.dueGameSecond} > 0`),
  ],
);
export const worldObligationEvent = pgTable(
  'world_obligation_event',
  {
    id: uuid('id').primaryKey(),
    ordinal: bigserial('ordinal', { mode: 'number' }).notNull(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    obligationId: uuid('obligation_id')
      .notNull()
      .references(() => worldObligation.id),
    obligationRevision: integer('obligation_revision').notNull(),
    gameSecond: bigint('game_second', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    details: jsonb('details').notNull().$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('world_obligation_event_revision_kind').on(
      t.obligationId,
      t.obligationRevision,
      t.kind,
    ),
    check(
      'world_obligation_event_kind',
      sql`${t.kind} in ('fired', 'postponed', 'cancelled')`,
    ),
  ],
);
export const campaignSettings = pgTable(
  'campaign_settings',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    settings: jsonb('settings').notNull().$type<unknown>(),
    profile: jsonb('profile').notNull().$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.revision] })],
);
export const campaignCommand = pgTable(
  'campaign_command',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    operationId: uuid('operation_id').notNull(),
    request: jsonb('request').notNull().$type<unknown>(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.operationId] })],
);

export const storyDelegationPolicy = pgTable(
  'story_delegation_policy',
  {
    storyId: uuid('story_id')
      .primaryKey()
      .references(() => story.id, { onDelete: 'restrict' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    allowedClass: text('allowed_class').notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check('story_delegation_policy_version', sql`${t.version} > 0`),
    check(
      'story_delegation_policy_class',
      sql`${t.allowedClass} = 'decline-harmless-invitation.v1'`,
    ),
  ],
);

export const storyDelegationPolicyCommand = pgTable(
  'story_delegation_policy_command',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    operationId: uuid('operation_id').notNull(),
    request: jsonb('request').notNull().$type<unknown>(),
    resultVersion: integer('result_version').notNull(),
  },
  (t) => [
    primaryKey({ name: 'story_delegation_policy_command_pkey', columns: [t.storyId, t.operationId] }),
    check(
      'story_delegation_policy_command_version',
      sql`${t.resultVersion} > 0`,
    ),
  ],
);

export const gameOffer = pgTable(
  'game_offer',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    narrativeRevision: integer('narrative_revision').notNull(),
    plans: jsonb('plans').notNull().$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique('game_offer_story_identity').on(t.storyId, t.id)],
);

export const campaignDelegatedOffer = pgTable(
  'campaign_delegated_offer',
  {
    offerId: uuid('offer_id')
      .primaryKey()
      .references(() => gameOffer.id, { onDelete: 'restrict' }),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    narrativeRevision: integer('narrative_revision').notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    fallbackActionKey: text('fallback_action_key').notNull(),
    fallbackPath: text('fallback_path').notNull(),
    sourceFingerprint: text('source_fingerprint').notNull(),
    capturedPolicyVersion: integer('captured_policy_version').notNull(),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    dueAt: timestamp('due_at', { withTimezone: true, precision: 3 }).notNull(),
    status: text('status').notNull(),
    controlRevision: integer('control_revision').notNull().default(0),
    remainingMs: integer('remaining_ms'),
    wakeEpoch: integer('wake_epoch').notNull(),
    actionOperationId: uuid('action_operation_id').notNull(),
    wakeOperationId: uuid('wake_operation_id').notNull(),
    selectedAt: timestamp('selected_at', { withTimezone: true, precision: 3 }),
    selectionSource: text('selection_source'),
  },
  (t) => [
    unique('campaign_delegated_offer_action_operation').on(t.actionOperationId),
    unique('campaign_delegated_offer_wake_operation').on(t.wakeOperationId),
    check(
      'campaign_delegated_offer_status',
      sql`${t.status} in ('armed', 'paused', 'revoked', 'held', 'admitted', 'consumed')`,
    ),
    check('campaign_delegated_offer_control_revision', sql`${t.controlRevision} >= 0`),
    check('campaign_delegated_offer_wake_epoch', sql`${t.wakeEpoch} >= 1`),
    check(
      'campaign_delegated_offer_policy_version',
      sql`${t.capturedPolicyVersion} > 0`,
    ),
    check(
      'campaign_delegated_offer_remaining_ms',
      sql`(${t.status} = 'paused' AND ${t.remainingMs} IS NOT NULL AND ${t.remainingMs} >= 0) OR (${t.status} <> 'paused' AND ${t.remainingMs} IS NULL)`,
    ),
  ],
);

export const gameActivity = pgTable('game_activity', {
  id: uuid('id').primaryKey(),
  storyId: uuid('story_id')
    .notNull()
    .references(() => story.id, { onDelete: 'cascade' }),
  plan: jsonb('plan').notNull().$type<unknown>(),
  state: text('state').notNull(),
  boundariesSettled: integer('boundaries_settled').notNull().default(0),
  revision: integer('revision').notNull().default(0),
  progress: jsonb('progress').notNull().$type<unknown>(),
});
export const gameActivityEvent = pgTable(
  'game_activity_event',
  {
    id: uuid('id').primaryKey(),
    ordinal: bigserial('ordinal', { mode: 'number' }).notNull(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => gameActivity.id),
    activityRevision: integer('activity_revision').notNull(),
    gameSecond: bigint('game_second', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    causeKey: text('cause_key').notNull(),
    label: text('label').notNull(),
    summary: text('summary').notNull(),
    details: jsonb('details').notNull().default({}).$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('game_activity_event_cause').on(t.activityId, t.causeKey, t.kind),
  ],
);
export const campaignReport = pgTable(
  'campaign_report',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    sourceKey: text('source_key').notNull(),
    source: jsonb('source').notNull().$type<unknown>(),
    sourcePassageId: uuid('source_passage_id')
      .notNull()
      .references(() => storyPassage.id, { onDelete: 'cascade' }),
    sourceRevision: integer('source_revision').notNull(),
    sourceGameSecond: bigint('source_game_second', {
      mode: 'number',
    }).notNull(),
    label: text('label').notNull(),
    factualSummary: text('factual_summary').notNull(),
    state: text('state').notNull().default('pending'),
    generationId: uuid('generation_id')
      .unique()
      .references(() => generation.id, { onDelete: 'restrict' }),
    report: jsonb('report').$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      precision: 3,
    }),
  },
  (t) => [unique('campaign_report_source').on(t.storyId, t.sourceKey)],
);
export const gameRoll = pgTable(
  'game_roll',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    operationId: uuid('operation_id').notNull(),
    segment: integer('segment').notNull(),
    checkKey: text('check_key').notNull(),
    gameSecond: bigint('game_second', { mode: 'number' }).notNull(),
    plan: jsonb('plan').notNull().$type<unknown>(),
    result: jsonb('result').notNull().$type<unknown>(),
    effects: jsonb('effects').notNull().$type<unknown>(),
  },
  (t) => [unique('game_roll_once').on(t.operationId, t.segment, t.checkKey)],
);
export const campaignConsequence = pgTable(
  'campaign_consequence',
  {
    operationId: uuid('operation_id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    passageId: uuid('passage_id').notNull(),
    baseRevision: integer('base_revision').notNull(),
    receipt: jsonb('receipt').notNull().$type<unknown>(),
    generationId: uuid('generation_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // One follow-up owns a narrative revision even if callers race before locking.
  (t) => [unique('campaign_consequence_base').on(t.storyId, t.baseRevision)],
);
export const gameActionReceipt = pgTable(
  'game_action_receipt',
  {
    operationId: uuid('operation_id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    offerId: uuid('offer_id').notNull(),
    actionKey: text('action_key').notNull(),
    baseRevision: integer('base_revision').notNull(),
    offer: jsonb('offer').notNull().$type<unknown>(),
    plan: jsonb('plan').notNull().$type<unknown>(),
    label: text('label').notNull(),
    intention: text('intention').notNull(),
    outcome: text('outcome').notNull(),
    outcomeText: text('outcome_text').notNull(),
    effects: jsonb('effects').notNull().$type<unknown>(),
    declarations: jsonb('declarations').notNull().$type<unknown>(),
    roll: jsonb('roll').$type<unknown>(),
    generationId: uuid('generation_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Consuming an offer permits exactly one receipt even across distinct commands.
  (t) => [unique('game_action_receipt_offer').on(t.storyId, t.offerId)],
);
export const gameActionExecution = pgTable(
  'game_action_execution',
  {
    operationId: uuid('operation_id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    offerId: uuid('offer_id').notNull(),
    actionKey: text('action_key').notNull(),
    baseRevision: integer('base_revision').notNull(),
    offer: jsonb('offer').notNull().$type<unknown>(),
    plan: jsonb('plan').notNull().$type<unknown>(),
    pendingResolution: jsonb('pending_resolution').$type<unknown>(),
    preparationGenerationId: uuid('preparation_generation_id').references(
      () => generation.id,
      { onDelete: 'restrict' },
    ),
    startGameSecond: bigint('start_game_second', { mode: 'number' }).notNull(),
    targetGameSecond: bigint('target_game_second', {
      mode: 'number',
    }).notNull(),
    state: text('state').notNull().default('running'),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true, precision: 3 }),
  },
  (t) => [
    unique('game_action_execution_offer').on(t.storyId, t.offerId),
    check(
      'game_action_execution_state',
      sql`${t.state} in ('running', 'paused', 'interrupted', 'settled')`,
    ),
    check(
      'game_action_execution_game_seconds',
      sql`${t.startGameSecond} >= 0 and ${t.targetGameSecond} > ${t.startGameSecond}`,
    ),
  ],
);
export const gameActionExecutionEvent = pgTable(
  'game_action_execution_event',
  {
    id: uuid('id').primaryKey(),
    ordinal: bigserial('ordinal', { mode: 'number' }).notNull(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    executionId: uuid('execution_id')
      .notNull()
      .references(() => gameActionExecution.operationId),
    executionRevision: integer('execution_revision').notNull(),
    gameSecond: bigint('game_second', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('game_action_execution_event_revision').on(
      t.executionId,
      t.executionRevision,
    ),
    check(
      'game_action_execution_event_kind',
      sql`${t.kind} in ('started', 'paused', 'resumed', 'pace-changed', 'interrupted', 'settled')`,
    ),
  ],
);

/** GM05 append-only public event projection; not game authority. */
export const storyPublicEvent = pgTable(
  'story_public_event',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => story.id, { onDelete: 'cascade' }),
    eventSequence: bigint('event_sequence', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    gameSecond: bigint('game_second', { mode: 'number' }),
    title: text('title').notNull(),
    summary: text('summary'),
    sourceKind: text('source_kind').notNull(),
    sourceId: uuid('source_id').notNull(),
    passageId: uuid('passage_id'),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique('story_public_event_sequence').on(t.storyId, t.eventSequence),
    unique('story_public_event_source').on(
      t.storyId,
      t.sourceKind,
      t.sourceId,
    ),
    check(
      'story_public_event_kind',
      sql`${t.kind} in ('passage-published', 'action-settled', 'action-interrupted', 'activity-development', 'world-development')`,
    ),
    check(
      'story_public_event_source_kind',
      sql`${t.sourceKind} in ('passage', 'action-execution', 'activity-event', 'world-obligation')`,
    ),
    check(
      'story_public_event_title',
      sql`char_length(${t.title}) >= 1 AND char_length(${t.title}) <= 200`,
    ),
    check(
      'story_public_event_summary',
      sql`${t.summary} IS NULL OR (char_length(${t.summary}) >= 1 AND char_length(${t.summary}) <= 500)`,
    ),
    check('story_public_event_sequence_positive', sql`${t.eventSequence} > 0`),
  ],
);
export const storytellerPreset = pgTable('storyteller_preset', {
  id: uuid('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  creative: jsonb('creative').notNull().$type<unknown>(),
  profile: jsonb('profile').notNull().$type<unknown>(),
});
