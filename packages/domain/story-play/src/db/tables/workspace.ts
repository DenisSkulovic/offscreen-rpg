import { sql } from 'drizzle-orm';
import {
  bigint,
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
} from 'drizzle-orm/pg-core';
import { collectionEdition } from '@offscreen/document-collections/db';
import { story } from '@offscreen/stories/db';
import { cText, hex64, inList, ts } from './columns.js';
import { storyPlayContent } from './content.js';
import { storyPlayAttempt } from './gameplay.js';

export const WORKING_SET_STATUSES = ['open', 'settled', 'closed'] as const;
export const WORKING_AREAS = ['candidate', 'scratch'] as const;
export const WORKING_FILE_STATES = ['live', 'removed', 'discarded'] as const;
export const WORKING_REVISION_STATES = [
  'live',
  'removed',
  'discarded',
] as const;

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

export const storyRetainedDraft = pgTable(
  'story_retained_draft',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    path: cText('path').notNull(),
    contentDigest: text('content_digest').notNull(),
    createdAtSequence: integer('created_at_sequence').notNull(),
    releasedAtSequence: integer('released_at_sequence'),
  },
  (t) => [
    foreignKey({
      name: 'story_retained_draft_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_retained_draft_content_fkey',
      columns: [t.storyId, t.contentDigest],
      foreignColumns: [storyPlayContent.storyId, storyPlayContent.digest],
    }).onDelete('restrict'),
    index('story_retained_draft_content_idx').on(t.storyId, t.contentDigest),
    // Active drafts, for the capacity check and the /drafts mount.
    index('story_retained_draft_active_idx')
      .on(t.storyId)
      .where(sql`released_at_sequence is null`),
    check('story_retained_draft_created_check', sql`created_at_sequence >= 0`),
    check(
      'story_retained_draft_released_check',
      sql`released_at_sequence is null or released_at_sequence >= created_at_sequence`,
    ),
  ],
);
