import type { AdminGrant } from '../admin.schema.js';
import type { AuditEntry } from './audit.repository.js';

/** The grant is the caller's own: grants are only ever looked up by actor. */
export const toDisclosureEntry = (
  grant: AdminGrant,
  action: 'account.summary.read' | 'account.usage.read',
  subjectUserId: string,
  correlationId: string,
): AuditEntry => ({
  actorUserId: grant.actorUserId,
  action,
  outcome: 'disclosure-authorized',
  coverage: 'subject',
  designationId: grant.designationId,
  subjectUserId,
  correlationId,
});

/** One row per disclosed account of a Usage list, or one for an empty list. */
export function toListedEntries(
  grant: AdminGrant,
  actorUserId: string,
  userIds: readonly string[],
  correlationId: string,
): AuditEntry[] {
  const row = {
    actorUserId,
    action: 'account.usage.read' as const,
    outcome: 'disclosure-authorized' as const,
    designationId: grant.designationId,
    correlationId,
  };
  return userIds.length > 0
    ? userIds.map((userId) => ({
        ...row,
        coverage: 'subject' as const,
        subjectUserId: userId,
      }))
    : [{ ...row, coverage: 'empty-list' as const, subjectUserId: null }];
}
