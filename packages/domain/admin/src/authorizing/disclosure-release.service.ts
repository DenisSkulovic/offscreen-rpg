import { ENTER_CONTROL, type Permission } from './access.rules.js';
import type { AccessService } from './access.service.js';
import { refused, succeeded } from './admin-result.mapper.js';
import type { AdminCaller, AdminResult } from './admin-result.types.js';
import type { AuditEntry, AuditRepository } from './audit.repository.js';

/** The last steps of a read: the audit row, then the session and grants again. */
export class DisclosureReleaseService {
  constructor(
    private readonly audit: AuditRepository,
    private readonly access: AccessService,
    private readonly now: () => Date,
  ) {}

  /** When what a response shows was observed. */
  observedAt(): string {
    return this.now().toISOString();
  }

  async releaseAudited<T>(
    caller: AdminCaller,
    entries: readonly AuditEntry[],
    permissions: readonly Permission[],
    response: T,
  ): Promise<AdminResult<T>> {
    await this.audit.write(entries);
    return this.releaseUnaudited(caller, permissions, response);
  }

  /** For a read that names no account, so it writes no audit row. */
  async releaseUnaudited<T>(
    caller: AdminCaller,
    permissions: readonly Permission[],
    response: T,
  ): Promise<AdminResult<T>> {
    const refusal = await this.access.whyNoLongerAllowed(caller, [
      ENTER_CONTROL,
      ...permissions,
    ]);
    return refusal ? refused(refusal) : succeeded(response);
  }
}
