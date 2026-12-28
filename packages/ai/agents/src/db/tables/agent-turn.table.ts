import { pgTable, unique, uuid } from 'drizzle-orm/pg-core';

/** One turn of an agent in its scope; whoever runs the turn opens it and points at it (AGT-165). */
export const agentTurn = pgTable(
  'agent_turn',
  {
    id: uuid('id').primaryKey(),
    scopeId: uuid('scope_id').notNull(),
  },
  (t) => [unique('agent_turn_scope_id_id_key').on(t.scopeId, t.id)],
);
