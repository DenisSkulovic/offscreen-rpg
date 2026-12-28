import { skillVersion } from '@offscreen/agents/db';
import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  uuid,
} from 'drizzle-orm/pg-core';
import { storytellerProfileRevision } from './profiles.table.js';

/** The skill versions a profile revision selects. Written once with the revision. */
export const storytellerProfileRevisionSkill = pgTable(
  'storyteller_profile_revision_skill',
  {
    profileRevisionId: uuid('profile_revision_id').notNull(),
    skillVersionId: uuid('skill_version_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'storyteller_profile_revision_skill_pkey',
      columns: [t.profileRevisionId, t.skillVersionId],
    }),
    foreignKey({
      name: 'storyteller_profile_revision_skill_profile_revision_id_fkey',
      columns: [t.profileRevisionId],
      foreignColumns: [storytellerProfileRevision.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'storyteller_profile_revision_skill_skill_version_id_fkey',
      columns: [t.skillVersionId],
      foreignColumns: [skillVersion.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('storyteller_profile_revision_skill_skill_version_id_idx').on(
      t.skillVersionId,
    ),
  ],
);
