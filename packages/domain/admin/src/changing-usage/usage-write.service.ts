import type { Db, Tx } from '@offscreen/db';
import type { AdministrationServices } from '@offscreen/usage/administration';
import type { Permission } from '../authorizing/access.rules.js';
import type { AccessService } from '../authorizing/access.service.js';
import type { AdminCaller } from '../authorizing/admin-result.types.js';
import type { DatabaseClockRepository } from '../authorizing/database-clock.repository.js';
import { inStep } from '../failures/failures.mapper.js';
import { GrantExpired, Rejected } from './change.errors.js';
import type { UsageChange, Written } from './change.types.js';

/** What Admin does with the allowance login around one change. */
export class UsageWriteService {
  constructor(
    private readonly usageDb: Db,
    private readonly usage: AdministrationServices,
    private readonly access: AccessService,
    private readonly clock: DatabaseClockRepository,
  ) {}

  /** A named account must be the target user's own: accounts are never deleted or moved. */
  async namesTheirAccount({
    targetUserId,
    accountId,
  }: UsageChange): Promise<boolean> {
    if (targetUserId === null || accountId === null) {
      return true;
    }
    const account = await inStep(
      'account-lookup',
      this.usage.accountUsage.readAccountUsage(this.usageDb, {
        userId: targetUserId,
        mode: 'live',
      }),
    );
    return account.status === 'account' && account.accountId === accountId;
  }

  /**
   * Usage's write, with the grants checked by the database clock before the change and again
   * right before commit. An expired grant, and any answer that saved nothing, rolls back.
   */
  async write(
    caller: AdminCaller,
    change: UsageChange,
    permission: Permission,
  ): Promise<Written> {
    try {
      return await this.usage.finance.financeTransaction(
        this.usageDb,
        async (tx, fin) => {
          await this.clock.boundTransaction(tx);
          await this.requireCurrentGrant(tx, caller, permission);
          const answer = await change.write(tx, fin);
          await this.requireCurrentGrant(tx, caller, permission);
          if (answer.status !== 'set' && answer.status !== 'existing') {
            throw new Rejected(answer);
          }
          return answer;
        },
      );
    } catch (error) {
      if (error instanceof Rejected) {
        return { status: 'committed', value: error.answer };
      }
      throw error;
    }
  }

  private async requireCurrentGrant(
    tx: Tx,
    caller: AdminCaller,
    permission: Permission,
  ): Promise<void> {
    if (
      !(await this.access.isCurrentAtDatabase(tx, caller.actorId, permission))
    ) {
      throw new GrantExpired();
    }
  }
}
