import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { collectionEdition } from '@offscreen/document-collections/db';
import { story, storyConfiguration, storyMember } from '@offscreen/stories/db';

/*
 * Story Play persistence (WVW-07 CHANGE "Relations", shared contracts
 * §1.1/§1.2/§2.1/§3.2/§4.1, WSP E2 §3, STOR-INV-1 §7.1). Every foreign key is
 * RESTRICT, except the content delta base, which is NO ACTION. Nothing is deleted.
 * Domain transitions (fence, ordinals, lock order, erasure) belong to the owning
 * operations; the constraints here fix shape, bounds and state.
 *
 * Privileges are NOT declared here: the T06 migration issues
 *   REVOKE UPDATE, DELETE ON story_play_content FROM game_runtime;
 *   GRANT UPDATE (encoding, base_digest, depth, chain_bytes, payload, erased_at, class)
 *     ON story_play_content TO game_runtime;
 * (no DELETE) and sets `payload` STORAGE EXTERNAL; see CHANGE "Relations".
 * `working_file.current_revision_seq` has no foreign key (revision rows reference
 * the file; the owning operation keeps the pointer valid under the set lock).
 */

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const hex64 = (column: string) => sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

/** `text` compared and ordered bytewise (C collation): working paths are case-sensitive. */
const cText = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"',
});
/** Binary column (zstd frames); read and written as a Node `Buffer`. */
const bytea = customType<{ data: Buffer }>({
  dataType: () => 'bytea',
});

export const ADMISSION_PURPOSES = [
  'initialization',
  'opening',
  'continuation',
  'prepared-opening',
] as const;
export const PUBLICATION_KINDS = ['foundation', 'passage'] as const;
export const OPENING_POLICIES = ['continue', 'hold'] as const;
export const OPENING_BLOCKS = [
  'funding_unavailable',
  'consent_expired',
] as const;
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
export const CONTENT_ENCODINGS = ['raw', 'zstd', 'zstd-delta'] as const;
export const CONTENT_CLASSES = ['authoritative', 'optional'] as const;
export const WORKING_SET_STATUSES = ['open', 'settled', 'closed'] as const;
export const WORKING_AREAS = ['candidate', 'scratch'] as const;
export const WORKING_FILE_STATES = ['live', 'removed', 'discarded'] as const;
export const WORKING_REVISION_STATES = [
  'live',
  'removed',
  'discarded',
] as const;
export const TOOL_EFFECT_STATUSES = [
  'reserved',
  'not_invoked',
  'invoked',
  'ok',
  'recoverable',
  'denied',
  'failed',
  'unknown',
  'cancelled',
] as const;
/** Delta-chain depth ceiling (STOR-INV-1 §7.1 chain policy). */
export const MAX_CONTENT_DEPTH = 32;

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
    // NULL exactly at base 0; the composite FK to story_publication is added by WVW-08.
    baseKind: text('base_kind'),
    openingPolicy: text('opening_policy'),
    openingBlock: text('opening_block'),
    chosenOptionOrdinal: integer('chosen_option_ordinal'),
    memberId: uuid('member_id').notNull(),
    configurationRevision: integer('configuration_revision').notNull(),
    intent: text('intent').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_play_admission_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_admission_member_id_fkey',
      columns: [t.memberId],
      foreignColumns: [storyMember.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_admission_configuration_fkey',
      columns: [t.storyId, t.configurationRevision],
      foreignColumns: [storyConfiguration.storyId, storyConfiguration.revision],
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
    terminalAt: ts('terminal_at'),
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
    kind: text('kind').notNull(),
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

/**
 * The story's single body store: working revisions, retained drafts, tool
 * inputs and results, model inputs and outputs. Insert-only except the columns
 * granted in T06. A tombstone (`erased_at` set) keeps its digest and has no
 * `root_depth_check`: its `base_digest` is NULL and its depth is unchanged.
 */
export const storyPlayContent = pgTable(
  'story_play_content',
  {
    storyId: uuid('story_id').notNull(),
    digest: text('digest').notNull(),
    mediaType: text('media_type').notNull(),
    byteLength: integer('byte_length').notNull(),
    encoding: text('encoding').notNull(),
    baseDigest: text('base_digest'),
    depth: smallint('depth').notNull(),
    chainBytes: integer('chain_bytes').notNull(),
    // STORAGE EXTERNAL is set by the T06 migration; NULL once erased.
    payload: bytea('payload'),
    erasedAt: ts('erased_at'),
    class: text('class').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_content_pkey',
      columns: [t.storyId, t.digest],
    }),
    foreignKey({
      name: 'story_play_content_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_content_base_fkey',
      columns: [t.storyId, t.baseDigest],
      foreignColumns: [t.storyId, t.digest],
    }).onDelete('no action'),
    index('story_play_content_base_idx').on(t.storyId, t.baseDigest),
    check('story_play_content_digest_check', hex64('digest')),
    check(
      'story_play_content_base_digest_check',
      sql`base_digest is null or base_digest ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'story_play_content_encoding_check',
      inList('encoding', CONTENT_ENCODINGS),
    ),
    check('story_play_content_class_check', inList('class', CONTENT_CLASSES)),
    check(
      'story_play_content_payload_erased_check',
      sql`(payload is null) = (erased_at is not null)`,
    ),
    check(
      'story_play_content_delta_base_check',
      sql`erased_at is not null or (encoding = 'zstd-delta') = (base_digest is not null)`,
    ),
    check(
      'story_play_content_depth_check',
      sql`depth between 0 and ${sql.raw(String(MAX_CONTENT_DEPTH))}`,
    ),
    check('story_play_content_chain_bytes_check', sql`chain_bytes >= 0`),
    check('story_play_content_byte_length_check', sql`byte_length >= 0`),
    check(
      'story_play_content_media_type_check',
      sql`char_length(media_type) between 1 and 255`,
    ),
  ],
);

export const workingSet = pgTable(
  'working_set',
  {
    id: uuid('id').primaryKey(),
    // One working set per attempt (WSP-E2-D1).
    attemptId: uuid('attempt_id').notNull(),
    collectionId: uuid('collection_id').notNull(),
    baseEdition: integer('base_edition').notNull(),
    // Monotonic per set; every mutation takes revision_seq + 1 under the set row lock.
    revisionSeq: bigint('revision_seq', { mode: 'number' })
      .notNull()
      .default(0),
    status: text('status').notNull().default('open'),
    createdAt: ts('created_at').notNull().defaultNow(),
    settledAt: ts('settled_at'),
  },
  (t) => [
    unique('working_set_attempt_id_key').on(t.attemptId),
    foreignKey({
      name: 'working_set_attempt_id_fkey',
      columns: [t.attemptId],
      foreignColumns: [storyPlayAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'working_set_base_edition_fkey',
      columns: [t.collectionId, t.baseEdition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    check('working_set_status_check', inList('status', WORKING_SET_STATUSES)),
    check('working_set_revision_seq_check', sql`revision_seq >= 0`),
  ],
);

export const workingFile = pgTable(
  'working_file',
  {
    workingSetId: uuid('working_set_id').notNull(),
    // The base id, or a fresh server UUID for every newly created document.
    documentId: uuid('document_id').notNull(),
    // NULL for a new document.
    baseVersionId: uuid('base_version_id'),
    // Set by the mount, never by the path name.
    area: text('area').notNull(),
    state: text('state').notNull(),
    path: cText('path').notNull(),
    // Points at story_play_working_revision; the file holds no body.
    currentRevisionSeq: bigint('current_revision_seq', {
      mode: 'number',
    }).notNull(),
    // revision_seq of the row's last mutation.
    revision: bigint('revision', { mode: 'number' }).notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'working_file_pkey',
      columns: [t.workingSetId, t.documentId],
    }),
    foreignKey({
      name: 'working_file_working_set_id_fkey',
      columns: [t.workingSetId],
      foreignColumns: [workingSet.id],
    }).onDelete('restrict'),
    // Tombstones and discarded rows hold no path uniqueness.
    uniqueIndex('working_file_live_path_key')
      .on(t.workingSetId, t.area, t.path)
      .where(sql`state = 'live'`),
    check('working_file_area_check', inList('area', WORKING_AREAS)),
    check('working_file_state_check', inList('state', WORKING_FILE_STATES)),
    check(
      'working_file_removed_area_check',
      sql`state <> 'removed' or area = 'candidate'`,
    ),
    check(
      'working_file_path_check',
      sql`octet_length(path) between 1 and 1024`,
    ),
    check(
      'working_file_revision_check',
      sql`current_revision_seq >= 1 and revision >= 1`,
    ),
  ],
);

export const workingReceipt = pgTable(
  'working_receipt',
  {
    workingSetId: uuid('working_set_id').notNull(),
    effectKey: text('effect_key').notNull(),
    // Tool + raw input; a key with a different intent is refused.
    intentSha256: text('intent_sha256').notNull(),
    result: jsonb('result').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'working_receipt_pkey',
      columns: [t.workingSetId, t.effectKey],
    }),
    foreignKey({
      name: 'working_receipt_working_set_id_fkey',
      columns: [t.workingSetId],
      foreignColumns: [workingSet.id],
    }).onDelete('restrict'),
    check('working_receipt_intent_sha256_check', hex64('intent_sha256')),
  ],
);

/** Append-only; one row per working mutation, in the mutation's transaction. */
export const storyPlayWorkingRevision = pgTable(
  'story_play_working_revision',
  {
    workingSetId: uuid('working_set_id').notNull(),
    documentId: uuid('document_id').notNull(),
    revisionSeq: bigint('revision_seq', { mode: 'number' }).notNull(),
    // Carried so content_digest can reference the story's content row.
    storyId: uuid('story_id').notNull(),
    state: text('state').notNull(),
    // Non-null exactly when live.
    contentDigest: text('content_digest'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_working_revision_pkey',
      columns: [t.workingSetId, t.documentId, t.revisionSeq],
    }),
    foreignKey({
      name: 'story_play_working_revision_file_fkey',
      columns: [t.workingSetId, t.documentId],
      foreignColumns: [workingFile.workingSetId, workingFile.documentId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_working_revision_content_fkey',
      columns: [t.storyId, t.contentDigest],
      foreignColumns: [storyPlayContent.storyId, storyPlayContent.digest],
    }).onDelete('restrict'),
    index('story_play_working_revision_content_idx').on(
      t.storyId,
      t.contentDigest,
    ),
    check(
      'story_play_working_revision_state_check',
      inList('state', WORKING_REVISION_STATES),
    ),
    check(
      'story_play_working_revision_content_digest_check',
      sql`(state = 'live') = (content_digest is not null)`,
    ),
    check('story_play_working_revision_seq_check', sql`revision_seq >= 1`),
  ],
);

export const storyPlayToolEffect = pgTable(
  'story_play_tool_effect',
  {
    attemptId: uuid('attempt_id').notNull(),
    effectKey: text('effect_key').notNull(),
    ordinal: integer('ordinal').notNull(),
    toolName: text('tool_name').notNull(),
    toolVersion: text('tool_version').notNull(),
    inputDigest: text('input_digest').notNull(),
    effectiveInputDigest: text('effective_input_digest').notNull(),
    status: text('status').notNull(),
    receiptRef: text('receipt_ref'),
    // {scope, document_id, revision, range} entries; validated by the owning operation.
    servedObservations: jsonb('served_observations'),
    resultDigest: text('result_digest'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_tool_effect_pkey',
      columns: [t.attemptId, t.effectKey],
    }),
    foreignKey({
      name: 'story_play_tool_effect_attempt_id_fkey',
      columns: [t.attemptId],
      foreignColumns: [storyPlayAttempt.id],
    }).onDelete('restrict'),
    unique('story_play_tool_effect_attempt_id_ordinal_key').on(
      t.attemptId,
      t.ordinal,
    ),
    check(
      'story_play_tool_effect_status_check',
      inList('status', TOOL_EFFECT_STATUSES),
    ),
    check('story_play_tool_effect_ordinal_check', sql`ordinal >= 1`),
    check('story_play_tool_effect_input_digest_check', hex64('input_digest')),
    check(
      'story_play_tool_effect_effective_input_digest_check',
      hex64('effective_input_digest'),
    ),
    check(
      'story_play_tool_effect_result_digest_check',
      sql`result_digest is null or result_digest ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);
