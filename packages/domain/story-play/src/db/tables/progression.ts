import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  type PgTableExtraConfigValue,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { story, storyConfiguration } from '@offscreen/stories/db';
import { storedText } from '@offscreen/text-versioning/db';
import { usageOperation } from '@offscreen/usage/db';
import { inList, ts } from './columns.js';

export const STEP_KINDS = ['opening', 'continuation'] as const;
export const STEP_MODES = ['live', 'scripted'] as const;
export const ATTEMPT_STATES = [
  'admitted',
  'running',
  'sealed',
  'published',
  'failed',
  'held',
  'fenced',
] as const;
/** The states in which an attempt can still change; at most one per step. */
export const NON_FINAL_ATTEMPT_STATES = [
  'admitted',
  'running',
  'sealed',
  'held',
] as const;
export const FAILURE_REASONS = [
  'work_limit',
  'deadline',
  'invalid_proposal',
  'model_failure',
  'cancelled',
] as const;
/** At most this many documents at hand after a passage (SP-81). */
export const MAX_DOCUMENTS_AT_HAND = 20;

const nonFinal = sql.raw(
  `state in (${NON_FINAL_ATTEMPT_STATES.map((s) => `'${s}'`).join(', ')})`,
);

export const storyPassage = pgTable(
  'story_passage',
  {
    storyId: uuid('story_id').notNull(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    textId: uuid('text_id').notNull(),
    options: jsonb('options').notNull(),
    provenance: text('provenance').notNull(),
    profileRevision: integer('profile_revision'),
    settings: jsonb('settings').notNull(),
    libraryEdition: integer('library_edition'),
    atHand: jsonb('at_hand').notNull(),
    stepId: uuid('step_id'),
    publishedAt: ts('published_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'story_passage_pkey', columns: [t.storyId, t.number] }),
    foreignKey({
      name: 'story_passage_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_passage_story_id_text_id_fkey',
      columns: [t.storyId, t.textId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_passage_step_id_fkey',
      columns: [t.stepId],
      foreignColumns: [storyStep.id],
    }).onDelete('restrict'),
    index('story_passage_story_id_number_desc_idx').on(
      t.storyId,
      t.number.desc(),
    ),
    check('story_passage_number_check', sql`number >= 1`),
    check(
      'story_passage_provenance_check',
      inList('provenance', ['generated', 'authored']),
    ),
    check(
      'story_passage_options_check',
      sql`jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 8`,
    ),
    check(
      'story_passage_at_hand_check',
      sql`jsonb_typeof(at_hand) = 'array' and jsonb_array_length(at_hand) <= ${sql.raw(String(MAX_DOCUMENTS_AT_HAND))}`,
    ),
    check(
      'story_passage_authored_step_check',
      sql`(provenance = 'authored') = (step_id is null)`,
    ),
  ],
);

export const storyChoice = pgTable(
  'story_choice',
  {
    storyId: uuid('story_id').notNull(),
    passage: integer('passage').notNull(),
    option: integer('option').notNull(),
    actorId: text('actor_id').notNull(),
    stepId: uuid('step_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'story_choice_pkey', columns: [t.storyId, t.passage] }),
    foreignKey({
      name: 'story_choice_passage_fkey',
      columns: [t.storyId, t.passage],
      foreignColumns: [storyPassage.storyId, storyPassage.number],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_choice_step_id_fkey',
      columns: [t.stepId],
      foreignColumns: [storyStep.id],
    }).onDelete('restrict'),
    check('story_choice_option_check', sql`option >= 0`),
  ],
);

/** The story's mode (SP-120) and inspection opt-in (SP-140), written once by either start. */
export const storySetting = pgTable(
  'story_setting',
  {
    storyId: uuid('story_id').primaryKey(),
    mode: text('mode').notNull(),
    inspect: boolean('inspect').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_setting_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    check('story_setting_mode_check', inList('mode', STEP_MODES)),
  ],
);

export const storyStep = pgTable(
  'story_step',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    base: integer('base').notNull(),
    kind: text('kind').notNull(),
    configurationRevision: integer('configuration_revision').notNull(),
    capture: jsonb('capture').notNull(),
    publishedPassage: integer('published_passage'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  // The step and the passage reference each other; the annotation breaks the type cycle.
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'story_step_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_step_configuration_fkey',
      columns: [t.storyId, t.configurationRevision],
      foreignColumns: [storyConfiguration.storyId, storyConfiguration.revision],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_step_published_passage_fkey',
      columns: [t.storyId, t.publishedPassage],
      foreignColumns: [storyPassage.storyId, storyPassage.number],
    }).onDelete('restrict'),
    unique('story_step_story_id_id_key').on(t.storyId, t.id),
    unique('story_step_story_id_base_key').on(t.storyId, t.base),
    unique('story_step_story_id_published_passage_key').on(
      t.storyId,
      t.publishedPassage,
    ),
    check('story_step_kind_check', inList('kind', STEP_KINDS)),
    check('story_step_base_check', sql`base >= 0`),
    check(
      'story_step_opening_base_check',
      sql`(kind = 'opening') = (base = 0)`,
    ),
  ],
);

export const storyAttempt = pgTable(
  'story_attempt',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    stepId: uuid('step_id').notNull(),
    number: integer('number').notNull(),
    state: text('state').notNull(),
    failureReason: text('failure_reason'),
    actorId: text('actor_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    capMicrousd: bigint('cap_microusd', { mode: 'number' }).notNull(),
    executionRef: text('execution_ref'),
    /** Erasure's request that a running attempt stop and fail as cancelled (SP-131). */
    cancelRequestedAt: ts('cancel_requested_at'),
    startDeadline: ts('start_deadline').notNull(),
    /** When the attempt began running: the work deadline runs from here (SP-197). */
    startedAt: ts('started_at'),
    proposal: jsonb('proposal'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    /** When recovery last examined the attempt, or its admission: the pass's order (SP-116), never a deadline. */
    recoveryExaminedAt: ts('recovery_examined_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_attempt_story_id_step_id_fkey',
      columns: [t.storyId, t.stepId],
      foreignColumns: [storyStep.storyId, storyStep.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_attempt_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    unique('story_attempt_story_id_id_key').on(t.storyId, t.id),
    unique('story_attempt_step_id_number_key').on(t.stepId, t.number),
    uniqueIndex('story_attempt_operation_id_idx').on(t.operationId),
    uniqueIndex('story_attempt_one_non_final_idx').on(t.stepId).where(nonFinal),
    index('story_attempt_recovery_idx')
      .on(t.recoveryExaminedAt, t.id)
      .where(nonFinal),
    check('story_attempt_state_check', inList('state', ATTEMPT_STATES)),
    check('story_attempt_number_check', sql`number >= 1`),
    check('story_attempt_cap_check', sql`cap_microusd > 0`),
    check(
      'story_attempt_failure_reason_check',
      sql`(state = 'failed') = (failure_reason is not null)`,
    ),
    check(
      'story_attempt_failure_reason_value_check',
      sql`failure_reason is null or ${inList('failure_reason', FAILURE_REASONS)}`,
    ),
  ],
);
