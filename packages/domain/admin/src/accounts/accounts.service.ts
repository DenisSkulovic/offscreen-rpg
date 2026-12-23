import { randomUUID } from 'node:crypto';
import {
  adminAccountSchema,
  adminAccountsSchema,
  type AdminAccount,
  type AdminAccounts,
  type AdminGrant,
  type AdminMe,
} from '../admin.schema.js';
import { ENTER_CONTROL } from '../authorizing/access.rules.js';
import type { AccessService } from '../authorizing/access.service.js';
import { refused, succeeded } from '../authorizing/admin-result.mapper.js';
import type {
  AdminCaller,
  AdminResult,
} from '../authorizing/admin-result.types.js';
import { toDisclosureEntry } from '../authorizing/audit.mapper.js';
import type { AuditEntry } from '../authorizing/audit.repository.js';
import type { DisclosureReleaseService } from '../authorizing/disclosure-release.service.js';
import type { PermissionService } from '../authorizing/permission.service.js';
import type { AccountLookupService } from './account-lookup.service.js';

/*
 * The staff reads of accounts. Each one checks the grant, reads, waits for the audit row to
 * be saved, then checks the session and grants again before returning anything.
 */
export class AccountsService {
  constructor(
    private readonly access: AccessService,
    private readonly permissions: PermissionService,
    private readonly lookup: AccountLookupService,
    private readonly disclosures: DisclosureReleaseService,
  ) {}

  /** The caller's own actions; says nothing about any account. */
  async describeCaller(caller: AdminCaller): Promise<AdminResult<AdminMe>> {
    if (!this.access.findGrant(caller.actorId, ENTER_CONTROL)) {
      return refused('forbidden');
    }
    const refusal = await this.access.whyNoLongerAllowed(caller, [
      ENTER_CONTROL,
    ]);
    if (refusal) {
      return refused(refusal);
    }
    const actions = this.access
      .listUnexpiredGrants(caller.actorId)
      .map((grant) => grant.action);
    return succeeded({
      environment: this.access.environment,
      actions: [...new Set(actions)],
    });
  }

  async listAccounts(caller: AdminCaller): Promise<AdminResult<AdminAccounts>> {
    const shell = this.access.findGrant(caller.actorId, ENTER_CONTROL);
    if (!shell) {
      return refused('forbidden');
    }
    const summaryGrants = this.findSummaryGrants(caller.actorId);
    const accounts = await this.lookup.findSummaries([...summaryGrants.keys()]);
    const response = adminAccountsSchema.parse({
      accounts,
      observedAt: this.disclosures.observedAt(),
    });
    const userIds = response.accounts.map(({ userId }) => userId);
    return this.disclosures.releaseAudited(
      caller,
      this.describeListing(caller, shell, summaryGrants, userIds),
      userIds.map((resourceUserId) => ({
        action: 'account.summary.read' as const,
        resourceUserId,
      })),
      response,
    );
  }

  async readAccount(
    caller: AdminCaller,
    targetUserId: string,
  ): Promise<AdminResult<AdminAccount>> {
    const action = 'account.summary.read';
    const allowed = await this.permissions.checkTarget(
      caller,
      action,
      targetUserId,
    );
    if (!allowed.ok) {
      return allowed;
    }
    const account = await this.lookup.findSummary(targetUserId);
    if (!account) {
      return this.permissions.refuseTarget(caller, action, allowed.shell);
    }
    const response = adminAccountSchema.parse({
      ...account,
      observedAt: this.disclosures.observedAt(),
    });
    return this.disclosures.releaseAudited(
      caller,
      [toDisclosureEntry(allowed.grant, action, targetUserId, randomUUID())],
      [allowed.permission],
      response,
    );
  }

  private findSummaryGrants(actorId: string): Map<string, AdminGrant> {
    const grants = new Map<string, AdminGrant>();
    for (const grant of this.access.listUnexpiredGrants(actorId)) {
      if (
        grant.action === 'account.summary.read' &&
        grant.resourceUserId !== null
      ) {
        grants.set(grant.resourceUserId, grant);
      }
    }
    return grants;
  }

  /** One row per disclosed account, or one for an empty list. */
  private describeListing(
    caller: AdminCaller,
    shell: AdminGrant,
    summaryGrants: ReadonlyMap<string, AdminGrant>,
    userIds: readonly string[],
  ): AuditEntry[] {
    const correlationId = randomUUID();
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
    if (disclosed.length > 0) {
      return disclosed;
    }
    return [
      {
        actorUserId: caller.actorId,
        action: 'account.summary.read',
        outcome: 'disclosure-authorized',
        coverage: 'empty-list',
        designationId: shell.designationId,
        subjectUserId: null,
        correlationId,
      },
    ];
  }
}
