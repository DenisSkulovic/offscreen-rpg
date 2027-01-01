import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { readDatabaseFailure } from '@offscreen/db';
import type { Tx } from '@offscreen/db';
import { text } from '../input/input-value.rules.js';
import { uuid } from '../input/input-value.schema.js';
import { LockWaitOver } from './lock-wait.errors.js';
import type { NamedPayer } from './payer.types.js';

/** Usage's advisory lock key; one lock for all of Usage's changes. */
const LOCK_KEY = 714_092_631;
/** Shared by authorizations, held alone by a freeze (USG-308). */
const FREEZE_LOCK_KEY = 714_092_632;
/** Held by a change of a platform limit (USG-309). */
const PLATFORM_LIMITS_LOCK_KEY = 714_092_633;
/** The longest wait for each of Usage's locks before the transaction is refused with `busy` (USG-313). */
const LOCK_WAIT = '1s';

const userId = text();

/** Usage's own locks: its one lock and the rows of the payers, those of the operators' changes, and how long each is waited for. */
export class FinanceLockRepository {
  /**
   * Runs `take`, which waits at most `LOCK_WAIT` for each lock, and then sets the wait again that the
   * caller had set for its own. A longer wait is thrown as `LockWaitOver` (USG-313).
   */
  async waitBriefly<T>(tx: Tx, take: () => Promise<T>): Promise<T> {
    const wait = await this.limitWait(tx);
    const taken = await this.takeInTime(take);
    await this.restoreWait(tx, wait);
    return taken;
  }

  /** `waitBriefly` for the last locks before the commit: nothing waits after them, so the locks are not held for one more statement. */
  async waitBrieflyAtEnd(tx: Tx, take: () => Promise<void>): Promise<void> {
    await this.limitWait(tx);
    await this.takeInTime(take);
  }

  /** Takes Usage's one lock for the transaction. */
  async takeLock(tx: Tx): Promise<void> {
    // Serializes every change of Usage: a total read under it stays true until the commit (USG-44).
    await this.lockAlone(tx, LOCK_KEY);
  }

  /** Keeps every freeze from being recorded until the transaction ends (USG-308). */
  async shareFreezeLock(tx: Tx): Promise<void> {
    // Serializes authorizations with a freeze, not with each other. One that waits lets none pass.
    await this.waitBriefly(tx, () =>
      tx.execute(sql`
        SELECT
          pg_advisory_xact_lock_shared(${FREEZE_LOCK_KEY})
      `),
    );
  }

  /** Waits for every authorization and freeze under way, and holds up the next ones (USG-308). */
  async takeFreezeLock(tx: Tx): Promise<void> {
    await this.waitBriefly(tx, () => this.lockAlone(tx, FREEZE_LOCK_KEY));
  }

  /** Waits for every other change of a platform limit (USG-309). */
  async takePlatformLimitsLock(tx: Tx): Promise<void> {
    // Serializes what the changes count and look up: the active limits and the change's identity.
    await this.waitBriefly(tx, () =>
      this.lockAlone(tx, PLATFORM_LIMITS_LOCK_KEY),
    );
  }

  /** Locks the accounts that the payer names, and returns them; none for one that names nobody (USG-319). */
  async lockPayers(tx: Tx, payer: NamedPayer): Promise<readonly string[]> {
    const named = await this.matchAccounts(tx, payer);
    if (named === undefined) {
      return [];
    }
    // Serializes the changes of one payer. In the order of the ids, so that two transactions with
    // several payers never wait for each other (USG-302). Beside rows that refer to the account.
    const { rows } = await tx.execute<{ readonly id: string }>(sql`
      SELECT
        account.id
      FROM
        usage_account AS account
      WHERE
        ${named}
      ORDER BY
        account.id
      FOR NO KEY UPDATE
    `);
    return rows.map(({ id }) => id);
  }

  /** Limits the wait for a lock to `LOCK_WAIT`, and returns the wait that was set. */
  private async limitWait(tx: Tx): Promise<string> {
    const { rows } = await tx.execute<{
      readonly previous: string | undefined;
    }>(sql`
      SELECT
        current_setting('lock_timeout') AS previous,
        set_config('lock_timeout', ${LOCK_WAIT}, TRUE)
    `);
    const previous = rows[0]?.previous;
    if (previous === undefined) {
      throw new Error('the lock timeout setting was not read');
    }
    return previous;
  }

  private async takeInTime<T>(take: () => Promise<T>): Promise<T> {
    try {
      return await take();
    } catch (error) {
      throw readDatabaseFailure(error)?.kind === 'lock_timeout'
        ? new LockWaitOver(error)
        : error;
    }
  }

  /** The caller's own locks wait as long as it had set, not as briefly as Usage's. */
  private async restoreWait(tx: Tx, wait: string): Promise<void> {
    await tx.execute(sql`
      SELECT
        set_config('lock_timeout', ${wait}, TRUE)
    `);
  }

  private async lockAlone(tx: Tx, key: number): Promise<void> {
    await tx.execute(sql`
      SELECT
        pg_advisory_xact_lock(${key})
    `);
  }

  /** Which accounts the payer names; undefined when it can name none. */
  private async matchAccounts(
    tx: Tx,
    payer: NamedPayer,
  ): Promise<SQL | undefined> {
    if (payer === 'nobody') {
      return undefined;
    }
    if ('userId' in payer) {
      return userId.safeParse(payer.userId).success
        ? sql`account.user_id = ${payer.userId}`
        : undefined;
    }
    if ('attemptId' in payer) {
      return uuid.safeParse(payer.attemptId).success
        ? this.matchPayerOfAttempt(payer.attemptId)
        : undefined;
    }
    const operationIds =
      'operationId' in payer
        ? [payer.operationId]
        : await payer.listOperations(tx);
    const known = operationIds.filter((id) => uuid.safeParse(id).success);
    return known.length === 0 ? undefined : this.matchPayersOf(known);
  }

  private matchPayerOfAttempt(attemptId: string): SQL {
    return sql`
      account.id = (
        SELECT
          operation.account_id
        FROM
          usage_attempt AS attempt
          INNER JOIN usage_operation AS operation ON operation.id = attempt.operation_id
        WHERE
          attempt.id = ${attemptId}
      )
    `;
  }

  private matchPayersOf(operationIds: readonly string[]): SQL {
    return sql`
      account.id = ANY (
        ARRAY(
          SELECT
            operation.account_id
          FROM
            usage_operation AS operation
          WHERE
            operation.id = ANY (${`{${operationIds.join(',')}}`}::uuid[])
        )
      )
    `;
  }
}
