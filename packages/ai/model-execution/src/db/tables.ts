import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { usageAttempt, usageOperation } from '@offscreen/usage/db';
import { storedText, textScope } from '@offscreen/text-versioning/db';

const CALL_STATES = [
  'recorded',
  'reserved',
  'authorized',
  'held',
  'accepted',
  'settled',
  'released',
] as const;

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });

const states = sql.raw(CALL_STATES.map((state) => `'${state}'`).join(','));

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
    state: text('state', { enum: CALL_STATES }).notNull(),
    resultTextId: uuid('result_text_id'),
    resultDigest: text('result_digest'),
    evidence: jsonb('evidence'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'model_call_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_scope_id_fkey',
      columns: [t.scopeId],
      foreignColumns: [textScope.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_usage_attempt_id_fkey',
      columns: [t.usageAttemptId],
      foreignColumns: [usageAttempt.id],
    }).onDelete('restrict'),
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
    check(
      'model_call_result_digest_check',
      sql`result_digest is null or result_digest ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);
