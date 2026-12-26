import { sql } from 'drizzle-orm';
import { foreignKey, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { modelImageJob } from './image-job.table.js';
import { ts } from './timestamp.table.js';

/**
 * A job's stored image (named by the job id) and provider job, waiting to be deleted (MEX-168). It
 * names no subject, story, participant or text. `attempted_at` is recorded just before each attempt,
 * so the queue's order is the longest waiting first (MEX-48).
 */
export const modelImageJobDisposal = pgTable(
  'model_image_job_disposal',
  {
    id: uuid('id').primaryKey(),
    requestId: text('request_id').notNull(),
    route: text('route').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    attemptedAt: ts('attempted_at'),
  },
  (t) => [
    foreignKey({
      name: 'model_image_job_disposal_id_fkey',
      columns: [t.id],
      foreignColumns: [modelImageJob.id],
    }).onDelete('restrict'),
    index('model_image_job_disposal_order_idx').on(
      sql`coalesce(${t.attemptedAt}, ${t.createdAt})`,
      t.id,
    ),
  ],
);
