import type { AdminGrant } from '../schemas/index.js';
import type { GrantedAction } from './access.rules.js';
import type { AuditEntry } from './access.repository.js';

type ReadAction = 'account.summary.read' | 'account.usage.read';

/** The grant is the caller's own: grants are only ever looked up by actor. */
export const toDisclosureEntry = (
  grant: AdminGrant,
  action: ReadAction,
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

/** The one row of a list that disclosed nobody. */
const toEmptyListEntry = (
  grant: AdminGrant,
  action: ReadAction,
  correlationId: string,
): AuditEntry => ({
  actorUserId: grant.actorUserId,
  action,
  outcome: 'disclosure-authorized',
  coverage: 'empty-list',
  designationId: grant.designationId,
  subjectUserId: null,
  correlationId,
});

/** One row per disclosed account of a Usage list, or one for an empty list. */
export function toListedEntries(
  grant: AdminGrant,
  userIds: readonly string[],
  correlationId: string,
): AuditEntry[] {
  return userIds.length > 0
    ? userIds.map((userId) =>
        toDisclosureEntry(grant, 'account.usage.read', userId, correlationId),
      )
    : [toEmptyListEntry(grant, 'account.usage.read', correlationId)];
}

/** One row per account of the granted list, under its own grant, or one under the shell's. */
export function toSummaryListEntries(
  shell: AdminGrant,
  summaryGrants: ReadonlyMap<string, AdminGrant>,
  userIds: readonly string[],
  correlationId: string,
): AuditEntry[] {
  const disclosed = userIds.map((userId) => {
    const grant = summaryGrants.get(userId);
    if (!grant) {
      throw new Error('AuthN returned a user that was not asked for');
    }
    return toDisclosureEntry(
      grant,
      'account.summary.read',
      userId,
      correlationId,
    );
  });
  return disclosed.length > 0
    ? disclosed
    : [toEmptyListEntry(shell, 'account.summary.read', correlationId)];
}

/** A refused target: the row names no user. */
export const toDenialEntry = (
  shell: AdminGrant,
  action: GrantedAction,
  correlationId: string,
): AuditEntry => ({
  actorUserId: shell.actorUserId,
  action,
  outcome: 'denied',
  coverage: 'denial',
  designationId: shell.designationId,
  subjectUserId: null,
  correlationId,
});

/** An authorized change attempt, correlated by its command ID. */
export const toChangeEntry = (
  grant: AdminGrant,
  change: {
    action: GrantedAction;
    targetUserId: string | null;
    commandId: string;
  },
): AuditEntry => ({
  actorUserId: grant.actorUserId,
  action: change.action,
  outcome: 'mutation-authorized',
  coverage: change.targetUserId === null ? 'platform' : 'subject',
  designationId: grant.designationId,
  subjectUserId: change.targetUserId,
  correlationId: change.commandId,
});
