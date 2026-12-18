import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { story, storyConfiguration } from '@offscreen/stories/db';
import { OPENING_POLICIES } from '../../schemas/commands.js';
import { hex64, inList, ts } from './columns.js';

export const ADMISSION_PURPOSES = [
  'initialization',
  'opening',
  'continuation',
  'prepared-opening',
] as const;
export const PUBLICATION_KINDS = ['foundation', 'passage'] as const;
export const PUBLICATION_PROVENANCES = ['generated', 'authored'] as const;
export const PUBLICATION_DOCUMENT_ROLES = ['passage', 'supporting'] as const;
/** At most this many immutable at-hand rows per publication (CHANGE Relations). */
export const MAX_AT_HAND = 20;
export const OPENING_BLOCKS = [
  'funding_unavailable',
  'consent_expired',
] as const;
export const ATTEMPT_START_STATES = ['pending', 'started'] as const;
export const ATTEMPT_STATUSES = [
  'running',
  'sealed',
  'published',
  'failed_known',
  'held',
] as const;
export const COMMAND_KINDS = [
  'launch',
  'decision',
  'opening-start',
  'retry',
] as const;
export const EXECUTION_MODES = ['live', 'scripted'] as const;
export type StoryPlayExecutionMode = (typeof EXECUTION_MODES)[number];

export type AdmissionPurpose = (typeof ADMISSION_PURPOSES)[number];
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const storyPlayAdmission = pgTable(
  'story_play_admission',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    purpose: text('purpose').$type<AdmissionPurpose>().notNull(),
    baseSequence: integer('base_sequence').notNull(),
    // STORED: PostgreSQL 18 defaults to VIRTUAL, which cannot be a unique or FK target.
    publicationSequence: integer('publication_sequence')
      .notNull()
      .generatedAlwaysAs(sql`base_sequence + 1`),
    publicationKind: text('publication_kind')
      .notNull()
      .generatedAlwaysAs(
        sql`CASE purpose WHEN 'initialization' THEN 'foundation' ELSE 'passage' END`,
      ),
    publicationProvenance: text('publication_provenance')
      .notNull()
      .generatedAlwaysAs(
        sql`CASE purpose WHEN 'prepared-opening' THEN 'authored' ELSE 'generated' END`,
      ),
    // NULL exactly at base 0; the composite base FK to story_publication is below (MATCH SIMPLE).
    baseKind: text('base_kind'),
    openingPolicy: text('opening_policy', { enum: OPENING_POLICIES }),
    openingBlock: text('opening_block', { enum: OPENING_BLOCKS }),
    chosenOptionOrdinal: integer('chosen_option_ordinal'),
    // Historical identifier, deliberately without an FK: admissions outlive member removal.
    memberId: uuid('member_id').notNull(),
    configurationRevision: integer('configuration_revision').notNull(),
    // NULL for prepared-opening and for provider-free fixture admissions; durable execution
    // refuses a NULL digest when it binds a Run.
    compositionDigest: text('composition_digest'),
    /** Immutable launch transport; set only on the base-sequence-zero root admission. */
    executionMode: text('execution_mode').$type<StoryPlayExecutionMode>(),
    intent: text('intent').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  // Explicit return type: admission and publication reference each other's columns.
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'story_play_admission_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_admission_configuration_fkey',
      columns: [t.storyId, t.configurationRevision],
      foreignColumns: [storyConfiguration.storyId, storyConfiguration.revision],
    }).onDelete('restrict'),
    // WVW-08: the base is a published slot of the same story with the kind its purpose requires.
    foreignKey({
      name: 'story_play_admission_base_fkey',
      columns: [t.storyId, t.baseSequence, t.baseKind],
      foreignColumns: [
        storyPublication.storyId,
        storyPublication.sequence,
        storyPublication.kind,
      ],
    }).onDelete('restrict'),
    unique('story_play_admission_story_id_base_sequence_key').on(
      t.storyId,
      t.baseSequence,
    ),
    // Referenced by WVW-08: ties a publication's slot, kind and provenance to the admission.
    unique('story_play_admission_publication_key').on(
      t.id,
      t.storyId,
      t.publicationSequence,
      t.publicationKind,
      t.publicationProvenance,
    ),
    check(
      'story_play_admission_purpose_check',
      inList('purpose', ADMISSION_PURPOSES),
    ),
    check('story_play_admission_base_sequence_check', sql`base_sequence >= 0`),
    check(
      'story_play_admission_base_zero_check',
      sql`(purpose in ('initialization', 'prepared-opening')) = (base_sequence = 0)`,
    ),
    check(
      'story_play_admission_base_kind_check',
      sql`base_kind is not distinct from (CASE purpose WHEN 'opening' THEN 'foundation' WHEN 'continuation' THEN 'passage' END)`,
    ),
    check(
      'story_play_admission_opening_policy_check',
      sql`(purpose = 'initialization') = (opening_policy is not null) and (opening_policy is null or opening_policy in ('continue', 'hold'))`,
    ),
    check(
      'story_play_admission_opening_block_check',
      sql`opening_block is null or (purpose = 'initialization' and opening_block in ('funding_unavailable', 'consent_expired'))`,
    ),
    check(
      'story_play_admission_chosen_option_check',
      sql`(purpose = 'continuation') = (chosen_option_ordinal is not null) and (chosen_option_ordinal is null or chosen_option_ordinal >= 0)`,
    ),
    check(
      'story_play_admission_configuration_revision_check',
      sql`configuration_revision >= 1`,
    ),
    check(
      'story_play_admission_composition_digest_check',
      sql`composition_digest is null or composition_digest ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'story_play_admission_prepared_composition_check',
      sql`purpose <> 'prepared-opening' or composition_digest is null`,
    ),
    check(
      'story_play_admission_execution_mode_values_check',
      sql`execution_mode is null or execution_mode in ('live', 'scripted')`,
    ),
    check(
      'story_play_admission_execution_mode_root_check',
      sql`(base_sequence = 0) = (execution_mode is not null)`,
    ),
  ],
);

export const storyPlayAttempt = pgTable(
  'story_play_attempt',
  {
    id: uuid('id').primaryKey(),
    admissionId: uuid('admission_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    status: text('status').$type<AttemptStatus>().notNull(),
    executorRef: text('executor_ref'),
    sealedDigest: text('sealed_digest'),
    // Rows, paths and digests only; a direct passage text lives in story_play_content.
    sealedProposal: jsonb('sealed_proposal'),
    recoveryRef: text('recovery_ref'),
    nextEventOrdinal: integer('next_event_ordinal').notNull().default(1),
    startedAt: ts('started_at').notNull().defaultNow(),
    // NULL only for provider-free fixture attempts.
    usageOperationId: uuid('usage_operation_id'),
    // The committed row is the start intent; the reconciler reads the pending ones.
    startState: text('start_state').notNull().default('pending'),
    startRequestedAt: ts('start_requested_at').notNull().defaultNow(),
    terminalAt: ts('terminal_at'),
    // Durable execution state, written by the attempt-control operations.
    heldReason: text('held_reason'),
    failureCode: text('failure_code'),
    erasurePendingAt: ts('erasure_pending_at'),
    deadline: ts('deadline'),
  },
  (t) => [
    foreignKey({
      name: 'story_play_attempt_admission_id_fkey',
      columns: [t.admissionId],
      foreignColumns: [storyPlayAdmission.id],
    }).onDelete('restrict'),
    unique('story_play_attempt_admission_id_ordinal_key').on(
      t.admissionId,
      t.ordinal,
    ),
    // Referenced by WVW-08.
    unique('story_play_attempt_id_admission_id_key').on(t.id, t.admissionId),
    unique('story_play_attempt_usage_operation_id_key').on(t.usageOperationId),
    index('story_play_attempt_pending_start_idx')
      .on(t.startState, t.startRequestedAt)
      .where(sql`start_state = 'pending'`),
    // The reconciler's other two selections.
    index('story_play_attempt_held_idx')
      .on(t.id)
      .where(sql`status = 'held'`),
    index('story_play_attempt_erasure_pending_idx')
      .on(t.id)
      .where(sql`erasure_pending_at is not null`),
    check(
      'story_play_attempt_start_state_check',
      inList('start_state', ATTEMPT_START_STATES),
    ),
    // One live attempt (running or sealed) per admission; `held` blocks by operation.
    uniqueIndex('story_play_attempt_one_live_key')
      .on(t.admissionId)
      .where(sql`status in ('running', 'sealed')`),
    check(
      'story_play_attempt_status_check',
      inList('status', ATTEMPT_STATUSES),
    ),
    check('story_play_attempt_ordinal_check', sql`ordinal >= 1`),
    check(
      'story_play_attempt_sealed_digest_check',
      sql`sealed_digest is null or sealed_digest ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'story_play_attempt_next_event_ordinal_check',
      sql`next_event_ordinal >= 1`,
    ),
  ],
);

export const storyPlayCommand = pgTable(
  'story_play_command',
  {
    actorUserId: text('actor_user_id').notNull(),
    commandKey: text('command_key').notNull(),
    kind: text('kind', { enum: COMMAND_KINDS }).notNull(),
    // Complete escaped canonical JSON; exact equality is authoritative.
    intent: text('intent').notNull(),
    intentDigest: text('intent_digest').notNull(),
    storyId: uuid('story_id').notNull(),
    admissionId: uuid('admission_id').notNull(),
    // NULL for a prepared-opening admission, which never has an attempt.
    attemptId: uuid('attempt_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_command_pkey',
      columns: [t.actorUserId, t.commandKey],
    }),
    foreignKey({
      name: 'story_play_command_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_command_admission_id_fkey',
      columns: [t.admissionId],
      foreignColumns: [storyPlayAdmission.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_command_attempt_id_fkey',
      columns: [t.attemptId],
      foreignColumns: [storyPlayAttempt.id],
    }).onDelete('restrict'),
    index('story_play_command_story_id_idx').on(t.storyId),
    index('story_play_command_admission_id_idx').on(t.admissionId),
    check('story_play_command_kind_check', inList('kind', COMMAND_KINDS)),
    check('story_play_command_intent_digest_check', hex64('intent_digest')),
    check(
      'story_play_command_actor_user_id_check',
      sql`char_length(actor_user_id) between 1 and 256`,
    ),
    check(
      'story_play_command_command_key_check',
      sql`char_length(command_key) between 1 and 256`,
    ),
  ],
);

/*
 * WVW-08 publication relations (CHANGE "Relations", shared contracts §3.1/§3.2).
 * story_play_admission.base_fkey and story_publication_admission_slot_fkey form a
 * table-level cycle, not a row cycle: a publication is inserted after its admission,
 * and an admission references only an earlier publication. Both are plain constraints
 * created in the T06 migration; the admission base FK is added by ALTER TABLE there
 * once story_publication exists.
 */
export const storyPublication = pgTable(
  'story_publication',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    sequence: integer('sequence').notNull(),
    admissionId: uuid('admission_id').notNull(),
    // NULL exactly when provenance = 'authored'.
    attemptId: uuid('attempt_id'),
    kind: text('kind').notNull(),
    provenance: text('provenance').notNull(),
    // NULL exactly for the foundation.
    passageOrdinal: integer('passage_ordinal'),
    // The publication at sequence - 1; NULL at sequence 1.
    priorPublicationId: uuid('prior_publication_id'),
    collectionEdition: integer('collection_edition').notNull(),
    passageDocumentId: uuid('passage_document_id'),
    passageVersionId: uuid('passage_version_id'),
    offeredIntentions: jsonb('offered_intentions'),
    effectiveConfigurationRevision: integer(
      'effective_configuration_revision',
    ).notNull(),
    preparedReleaseKey: text('prepared_release_key'),
    preparedReleaseVersion: text('prepared_release_version'),
    preparedReleaseDigest: text('prepared_release_digest'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_publication_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    // The publication sits in its admission's slot with the kind and provenance its purpose requires.
    foreignKey({
      name: 'story_publication_admission_slot_fkey',
      columns: [t.admissionId, t.storyId, t.sequence, t.kind, t.provenance],
      foreignColumns: [
        storyPlayAdmission.id,
        storyPlayAdmission.storyId,
        storyPlayAdmission.publicationSequence,
        storyPlayAdmission.publicationKind,
        storyPlayAdmission.publicationProvenance,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_publication_attempt_fkey',
      columns: [t.attemptId, t.admissionId],
      foreignColumns: [storyPlayAttempt.id, storyPlayAttempt.admissionId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_publication_prior_fkey',
      columns: [t.priorPublicationId],
      foreignColumns: [t.id],
    }).onDelete('restrict'),
    unique('story_publication_story_id_sequence_key').on(t.storyId, t.sequence),
    unique('story_publication_admission_id_key').on(t.admissionId),
    unique('story_publication_story_id_passage_ordinal_key').on(
      t.storyId,
      t.passageOrdinal,
    ),
    // Referenced by story_play_admission.base_fkey.
    unique('story_publication_story_id_sequence_kind_key').on(
      t.storyId,
      t.sequence,
      t.kind,
    ),
    check('story_publication_kind_check', inList('kind', PUBLICATION_KINDS)),
    check(
      'story_publication_provenance_check',
      inList('provenance', PUBLICATION_PROVENANCES),
    ),
    check('story_publication_sequence_check', sql`sequence >= 1`),
    check(
      'story_publication_attempt_provenance_check',
      sql`(provenance = 'generated') = (attempt_id is not null)`,
    ),
    check(
      'story_publication_foundation_passage_check',
      sql`(kind = 'foundation') = (passage_ordinal is null and passage_document_id is null and passage_version_id is null and offered_intentions is null)`,
    ),
    check(
      'story_publication_passage_columns_check',
      sql`kind = 'foundation' or (passage_ordinal >= 1 and passage_document_id is not null and passage_version_id is not null and offered_intentions is not null)`,
    ),
    check(
      'story_publication_prepared_release_check',
      sql`(provenance = 'authored') = (prepared_release_key is not null and prepared_release_version is not null and prepared_release_digest is not null) and (provenance = 'authored' or (prepared_release_key is null and prepared_release_version is null and prepared_release_digest is null))`,
    ),
    check(
      'story_publication_prior_check',
      sql`(sequence = 1) = (prior_publication_id is null)`,
    ),
    check(
      'story_publication_configuration_revision_check',
      sql`effective_configuration_revision >= 1`,
    ),
  ],
);

export const storyPublicationDocument = pgTable(
  'story_publication_document',
  {
    publicationId: uuid('publication_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    role: text('role', { enum: PUBLICATION_DOCUMENT_ROLES }).notNull(),
  },
  (t) => [
    primaryKey({
      name: 'story_publication_document_pkey',
      columns: [t.publicationId, t.documentId],
    }),
    foreignKey({
      name: 'story_publication_document_publication_id_fkey',
      columns: [t.publicationId],
      foreignColumns: [storyPublication.id],
    }).onDelete('restrict'),
    check(
      'story_publication_document_role_check',
      inList('role', PUBLICATION_DOCUMENT_ROLES),
    ),
  ],
);

export const storyPublicationAtHand = pgTable(
  'story_publication_at_hand',
  {
    publicationId: uuid('publication_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    scope: text('scope').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'story_publication_at_hand_pkey',
      columns: [t.publicationId, t.ordinal],
    }),
    foreignKey({
      name: 'story_publication_at_hand_publication_id_fkey',
      columns: [t.publicationId],
      foreignColumns: [storyPublication.id],
    }).onDelete('restrict'),
    check(
      'story_publication_at_hand_ordinal_check',
      sql`ordinal >= 0 and ordinal < ${sql.raw(String(MAX_AT_HAND))}`,
    ),
  ],
);
