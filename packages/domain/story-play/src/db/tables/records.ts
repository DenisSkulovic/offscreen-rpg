import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { collectionDocument } from '@offscreen/document-collections/db';
import { story } from '@offscreen/stories/db';
import { storedText } from '@offscreen/text-versioning/db';
import { hex64, inList, ts } from './columns.js';
import { storyAttempt, storyStep } from './progression.js';

export const TOOL_CALL_STATES = ['applied', 'not_invoked', 'unknown'] as const;
export const DOCUMENT_CLASSES = ['spoiler_sensitive', 'ordinary'] as const;

/** One model call of an attempt (the generation-step call record). */
export const storyModelCall = pgTable(
  'story_model_call',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    attemptId: uuid('attempt_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    deadline: ts('deadline').notNull(),
    inputTextId: uuid('input_text_id').notNull(),
    reservationKey: text('reservation_key').notNull(),
    physicalAttemptKey: text('physical_attempt_key'),
    state: text('state').notNull(),
    resultTextId: uuid('result_text_id'),
    resultDigest: text('result_digest'),
    evidence: jsonb('evidence'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_model_call_story_id_attempt_id_fkey',
      columns: [t.storyId, t.attemptId],
      foreignColumns: [storyAttempt.storyId, storyAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_model_call_story_id_input_text_id_fkey',
      columns: [t.storyId, t.inputTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_model_call_story_id_result_text_id_fkey',
      columns: [t.storyId, t.resultTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    unique('story_model_call_attempt_id_ordinal_key').on(
      t.attemptId,
      t.ordinal,
    ),
    index('story_model_call_attempt_id_state_idx').on(t.attemptId, t.state),
    check('story_model_call_ordinal_check', sql`ordinal >= 1`),
    check(
      'story_model_call_state_check',
      sql`char_length(state) between 1 and 64`,
    ),
    check(
      'story_model_call_result_digest_check',
      sql`result_digest is null or result_digest ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

/** One tool call of an attempt, identified by its effect key. */
export const storyToolCall = pgTable(
  'story_tool_call',
  {
    storyId: uuid('story_id').notNull(),
    attemptId: uuid('attempt_id').notNull(),
    effectKey: text('effect_key').notNull(),
    tool: text('tool').notNull(),
    inputDigest: text('input_digest').notNull(),
    state: text('state').notNull(),
    resultTextId: uuid('result_text_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_tool_call_pkey',
      columns: [t.attemptId, t.effectKey],
    }),
    foreignKey({
      name: 'story_tool_call_story_id_attempt_id_fkey',
      columns: [t.storyId, t.attemptId],
      foreignColumns: [storyAttempt.storyId, storyAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_tool_call_story_id_result_text_id_fkey',
      columns: [t.storyId, t.resultTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    check('story_tool_call_input_digest_check', hex64('input_digest')),
    check('story_tool_call_state_check', inList('state', TOOL_CALL_STATES)),
    check(
      'story_tool_call_tool_check',
      sql`char_length(tool) between 1 and 64`,
    ),
  ],
);

/** One revision of one workspace file of a step; a deletion has no text. */
export const storyWorkspaceRevision = pgTable(
  'story_workspace_revision',
  {
    storyId: uuid('story_id').notNull(),
    stepId: uuid('step_id').notNull(),
    path: text('path').notNull(),
    revision: integer('revision').notNull(),
    textId: uuid('text_id'),
    deleted: boolean('deleted').notNull().default(false),
    attemptId: uuid('attempt_id').notNull(),
    toolCallKey: text('tool_call_key').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_workspace_revision_pkey',
      columns: [t.stepId, t.path, t.revision],
    }),
    foreignKey({
      name: 'story_workspace_revision_story_id_step_id_fkey',
      columns: [t.storyId, t.stepId],
      foreignColumns: [storyStep.storyId, storyStep.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_workspace_revision_story_id_attempt_id_fkey',
      columns: [t.storyId, t.attemptId],
      foreignColumns: [storyAttempt.storyId, storyAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_workspace_revision_story_id_text_id_fkey',
      columns: [t.storyId, t.textId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_workspace_revision_tool_call_fkey',
      columns: [t.attemptId, t.toolCallKey],
      foreignColumns: [storyToolCall.attemptId, storyToolCall.effectKey],
    }).onDelete('restrict'),
    index('story_workspace_revision_step_id_revision_idx').on(
      t.stepId,
      t.revision,
    ),
    check('story_workspace_revision_revision_check', sql`revision >= 1`),
    check(
      'story_workspace_revision_deleted_check',
      sql`deleted = (text_id is null)`,
    ),
  ],
);

/** The spoiler class of a Library document (SP-63, SP-160). */
export const storyDocumentClass = pgTable(
  'story_document_class',
  {
    libraryId: uuid('library_id').notNull(),
    documentId: uuid('document_id').notNull(),
    class: text('class').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'story_document_class_pkey',
      columns: [t.libraryId, t.documentId],
    }),
    foreignKey({
      name: 'story_document_class_document_id_fkey',
      columns: [t.documentId],
      foreignColumns: [collectionDocument.id],
    }).onDelete('restrict'),
    check(
      'story_document_class_class_check',
      inList('class', DOCUMENT_CLASSES),
    ),
  ],
);

/** Every development inspection read or stream, written before the read it audits (SP-141). */
export const storyInspectionAudit = pgTable(
  'story_inspection_audit',
  {
    id: uuid('id').primaryKey(),
    developerId: text('developer_id').notNull(),
    storyId: uuid('story_id').notNull(),
    subject: text('subject').notNull(),
    granted: boolean('granted').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_inspection_audit_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    index('story_inspection_audit_story_id_occurred_at_idx').on(
      t.storyId,
      t.occurredAt,
    ),
    check(
      'story_inspection_audit_subject_check',
      sql`char_length(subject) between 1 and 256`,
    ),
  ],
);
