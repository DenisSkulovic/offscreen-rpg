import type { Db } from '@offscreen/db';
import type { Permission } from '../authorizing/access.rules.js';
import type { AccessService } from '../authorizing/access.service.js';
import { refused, succeeded } from '../authorizing/admin-result.mapper.js';
import type {
  AdminCaller,
  AdminResult,
} from '../authorizing/admin-result.types.js';
import { inStep } from '../failures/failures.mapper.js';

/**
 * One read of Usage with the grants checked by the database clock before reading and again
 * before anything is released or audited.
 */
export class GrantedReadService {
  constructor(
    private readonly usageDb: Db,
    private readonly access: AccessService,
  ) {}

  async readWhileGranted<T>(
    caller: AdminCaller,
    permission: Permission,
    read: () => Promise<T>,
  ): Promise<AdminResult<T>> {
    if (!(await this.isCurrent(caller, permission))) {
      return refused('not_available');
    }
    const value = await inStep('usage-read', read());
    return (await this.isCurrent(caller, permission))
      ? succeeded(value)
      : refused('not_available');
  }

  private isCurrent(
    caller: AdminCaller,
    permission: Permission,
  ): Promise<boolean> {
    return inStep(
      'grant-check',
      this.access.isCurrentAtDatabase(this.usageDb, caller.actorId, permission),
    );
  }
}
