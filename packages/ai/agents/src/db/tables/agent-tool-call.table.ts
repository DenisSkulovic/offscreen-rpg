import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { storedText } from '@offscreen/text-versioning/db';
import { agentTurn } from './agent-turn.table.js';

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const hex64 = (column: string) => sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

export const TOOL_CALL_STATES = ['applied', 'not_invoked', 'unknown'] as const;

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
    /** The order the calls were recorded in (AGT-176); `created_at` follows the clock, which can step back. */
    sequence: bigint('sequence', { mode: 'number' })
      .notNull()
      .generatedByDefaultAsIdentity(),
  },
  (t) => [
    primaryKey({
      name: 'agent_tool_call_pkey',
      columns: [t.turnId, t.effectKey],
    }),
    // The primary key, which begins with the turn, finds the calls of a turn.
    foreignKey({
      name: 'agent_tool_call_scope_id_turn_id_fkey',
      columns: [t.scopeId, t.turnId],
      foreignColumns: [agentTurn.scopeId, agentTurn.id],
    }).onDelete('restrict'),
    // No index: stored texts are never deleted, an erasure empties them.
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
