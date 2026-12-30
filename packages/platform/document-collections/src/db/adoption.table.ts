import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  uuid,
} from 'drizzle-orm/pg-core';
import { collectionEdition } from './edition.table.js';

/** Who holds which adopted edition: the adopter is an id of the consumer's, such as a story's. */
export const collectionAdoption = pgTable(
  'collection_adoption',
  {
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    adopterId: uuid('adopter_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_adoption_pkey',
      columns: [t.collectionId, t.edition, t.adopterId],
    }),
    foreignKey({
      name: 'collection_adoption_edition_fkey',
      columns: [t.collectionId, t.edition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    // One adopter's records are given back together.
    index('collection_adoption_adopter_id_idx').on(t.adopterId),
  ],
);
