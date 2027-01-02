import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { StepEvidence } from '@offscreen/models/execution';
import { usageAttempt, usageOperation } from '@offscreen/usage/db';
import { storedText, textScope } from '@offscreen/text-versioning/db';
import { ts } from './timestamp.table.js';

export const MODEL_CALL_STATES = [
  'recorded',
  'reserved',
  'authorized',
  'accepted',
  'settled',
  'released',
] as const;

const states = sql.raw(
  MODEL_CALL_STATES.map((state) => `'${state}'`).join(','),
);

/** One funded model call, identified by its Usage operation and ordinal (MEX-23). Only this package writes it. */
export const modelCall = pgTable(
  'model_call',
  {
    id: uuid('id').primaryKey(),
    operationId: uuid('operation_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    scopeId: uuid('scope_id').notNull(),
    deadline: ts('deadline').notNull(),
    inputTextId: uuid('input_text_id').notNull(),
    reservationKey: text('reservation_key').notNull(),
    usageAttemptId: uuid('usage_attempt_id'),
    state: text('state', { enum: MODEL_CALL_STATES }).notNull(),
    resultTextId: uuid('result_text_id'),
    /** What the reply stated; null while there is none, and for a call settled without it (MEX-224). */
    evidence: jsonb('evidence').$type<Partial<StepEvidence>>(),
    /** What the call was sent with, without any text; null for a call recorded before this was kept (MEX-225). */
    inputs: jsonb('inputs'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'model_call_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    // No index: a scope of texts is never deleted, an erasure marks it.
    foreignKey({
      name: 'model_call_scope_id_fkey',
      columns: [t.scopeId],
      foreignColumns: [textScope.id],
    }).onDelete('restrict'),
    // No index: Usage deletes no attempt, and no call is looked up by one.
    foreignKey({
      name: 'model_call_usage_attempt_id_fkey',
      columns: [t.usageAttemptId],
      foreignColumns: [usageAttempt.id],
    }).onDelete('restrict'),
    // No index on either text key: stored texts are never deleted, an erasure empties them.
    foreignKey({
      name: 'model_call_scope_id_input_text_id_fkey',
      columns: [t.scopeId, t.inputTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_scope_id_result_text_id_fkey',
      columns: [t.scopeId, t.resultTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    unique('model_call_operation_id_ordinal_key').on(t.operationId, t.ordinal),
    unique('model_call_operation_id_reservation_key_key').on(
      t.operationId,
      t.reservationKey,
    ),
    check('model_call_ordinal_check', sql`ordinal >= 1`),
    check('model_call_state_check', sql`state in (${states})`),
    // `IS TRUE`: a member that is missing makes its condition null, which a check would let pass.
    check(
      'model_call_inputs_check',
      sql`
        inputs IS NULL
        OR (
          jsonb_typeof(inputs -> 'instructions') = 'object'
          AND inputs -> 'instructions' <> '{}'::jsonb
          AND jsonb_typeof(inputs -> 'model') = 'string'
          AND jsonb_typeof(inputs -> 'tools') = 'array'
          AND jsonb_typeof(inputs -> 'settings') = 'object'
        ) IS TRUE
      `,
    ),
  ],
);
