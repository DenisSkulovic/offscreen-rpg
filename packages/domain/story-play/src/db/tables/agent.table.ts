import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { storedText } from '@offscreen/text-versioning/db';
import { hex64, inList, ts } from './column.table.js';

export const TOOL_CALL_STATES = ['applied', 'not_invoked', 'unknown'] as const;

/** One turn of an agent in its scope; whoever runs the turn inserts it and points at it (SP-205). */
export const agentTurn = pgTable(
  'agent_turn',
  {
    id: uuid('id').primaryKey(),
    scopeId: uuid('scope_id').notNull(),
  },
  (t) => [unique('agent_turn_scope_id_id_key').on(t.scopeId, t.id)],
);

/** One tool call of a turn, identified by its effect key. */
export const agentToolCall = pgTable(
  'agent_tool_call',
  {
    scopeId: uuid('scope_id').notNull(),
    turnId: uuid('turn_id').notNull(),
    effectKey: text('effect_key').notNull(),
    tool: text('tool').notNull(),
    inputDigest: text('input_digest').notNull(),
    state: text('state').notNull(),
    resultTextId: uuid('result_text_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
    /** The order the calls were recorded in (SP-328); `created_at` follows the clock, which can step back. */
    sequence: bigint('sequence', { mode: 'number' })
      .notNull()
      .generatedByDefaultAsIdentity(),
  },
  (t) => [
    primaryKey({
      name: 'agent_tool_call_pkey',
      columns: [t.turnId, t.effectKey],
    }),
    foreignKey({
      name: 'agent_tool_call_scope_id_turn_id_fkey',
      columns: [t.scopeId, t.turnId],
      foreignColumns: [agentTurn.scopeId, agentTurn.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'agent_tool_call_scope_id_result_text_id_fkey',
      columns: [t.scopeId, t.resultTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    check('agent_tool_call_input_digest_check', hex64('input_digest')),
    check('agent_tool_call_state_check', inList('state', TOOL_CALL_STATES)),
    check(
      'agent_tool_call_tool_check',
      sql`char_length(tool) between 1 and 64`,
    ),
  ],
);
