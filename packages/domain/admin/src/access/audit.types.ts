import type { accessAudit } from '../db/access-audit.table.js';

type Row = typeof accessAudit.$inferInsert;

export type AuditEntry = Pick<
  Row,
  | 'actorUserId'
  | 'action'
  | 'outcome'
  | 'coverage'
  | 'designationId'
  | 'subjectUserId'
  | 'correlationId'
> & { id?: string };
