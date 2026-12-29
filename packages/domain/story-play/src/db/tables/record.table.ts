import { agentToolCall } from '@offscreen/agents/db';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { story } from '@offscreen/stories/db';
import { storedText } from '@offscreen/text-versioning/db';
import { ts } from './column.table.js';
import { storyAttempt, storyStep } from './progression.table.js';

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
    // The primary key, which begins with the step, finds the revisions of a step.
    foreignKey({
      name: 'story_workspace_revision_story_id_step_id_fkey',
      columns: [t.storyId, t.stepId],
      foreignColumns: [storyStep.storyId, storyStep.id],
    }).onDelete('restrict'),
    // No index on this or the next two keys: attempts, stored texts and tool calls are never
    // deleted, an erasure empties them, and no revision is looked up by them.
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
      foreignColumns: [agentToolCall.turnId, agentToolCall.effectKey],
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

/** Every development inspection read or stream, written before the read it audits (SP-323). */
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
