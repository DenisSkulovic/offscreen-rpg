import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { readDatabaseFailure } from '@offscreen/db';
import type { Tx } from '@offscreen/db';
import { text } from '../input/input-value.rules.js';
import { uuid } from '../input/input-value.schema.js';
import { LockWaitOver } from './lock-wait.errors.js';
import type { NamedPayer } from './payer.types.js';
import type { LockName } from './refusal.rules.js';

/** Usage's advisory lock key; one lock for all of Usage's changes. */
const LOCK_KEY = 714_092_631;
/** Shared by authorizations, held alone by a freeze (USG-308). */
const FREEZE_LOCK_KEY = 714_092_632;
/** Held by a change of a platform limit (USG-309). */
const PLATFORM_LIMITS_LOCK_KEY = 714_092_633;
/** The class of the locks held by a change of one account's limit, one for each account (USG-322). */
const ACCOUNT_LIMITS_LOCK_CLASS = 714_092_634;
/** The longest wait for each of Usage's locks before the transaction is refused with `busy` (USG-313). */
const LOCK_WAIT = '1s';

const userId = text();

/**
 * Usage's own locks: its one lock, the rows of the payers, and those of the operators' changes. Each
 * method limits its own wait to `LOCK_WAIT`; a longer one is thrown as `LockWaitOver` (USG-313).
 */
export class FinanceLockRepository {
  /** Takes Usage's one lock for the transaction. */
  async takeLock(tx: Tx): Promise<void> {
    // Serializes every change of Usage: a total read under it stays true until the commit (USG-44).
    await this.lockAlone(tx, 'usage', LOCK_KEY);
  }

  /** Keeps every freeze from being recorded until the transaction ends (USG-308). */
  async shareFreezeLock(tx: Tx): Promise<void> {
    // Serializes authorizations with a freeze, not with each other. One that waits lets none pass.
    await this.lockInTime(
      tx,
      'freeze',
      sql`
        SELECT
          pg_advisory_xact_lock_shared(${FREEZE_LOCK_KEY})::text AS locked
        FROM
          limited
        WHERE
          limited.wait IS NOT NULL
      `,
    );
  }

  /** Waits for every authorization and freeze under way, and holds up the next ones (USG-308). */
  async takeFreezeLock(tx: Tx): Promise<void> {
    await this.lockAlone(tx, 'freeze', FREEZE_LOCK_KEY);
  }

  /** Waits for every other change of a platform limit (USG-309). */
  async takePlatformLimitsLock(tx: Tx): Promise<void> {
    // Serializes what the changes count and look up: the active limits and the change's identity.
    await this.lockAlone(tx, 'platform_limits', PLATFORM_LIMITS_LOCK_KEY);
  }

  /** Waits for every other change of this account's limits (USG-322). */
  async takeAccountLimitsLock(tx: Tx, accountId: string): Promise<void> {
    // Serializes what the changes count and look up, as for the platform. An advisory lock: the login
    // of local Admin may not lock the account's row. The id is hashed as a uuid, in any case written.
    await this.lockInTime(
      tx,
      'account_limits',
      sql`
        SELECT
          pg_advisory_xact_lock(
            ${ACCOUNT_LIMITS_LOCK_CLASS},
            hashtext (${accountId}::uuid::text)
          )::text AS locked
        FROM
          limited
        WHERE
          limited.wait IS NOT NULL
      `,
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
    const ids = await this.lockInTime<readonly string[]>(
      tx,
      'payers',
      sql`
        SELECT
          array_agg(
            payer.id::text
            ORDER BY
              payer.id
          ) AS locked
        FROM
          (
            SELECT
              account.id
            FROM
              usage_account AS account
              CROSS JOIN limited
            WHERE
              limited.wait IS NOT NULL
              AND ${named}
            ORDER BY
              account.id
            FOR NO KEY UPDATE OF
              account
          ) AS payer
      `,
    );
    return ids ?? [];
  }

  /**
   * Runs `take`, which waits for the totals, the last locks before the commit. Nothing waits after
   * them, so they are not held for one more statement that sets the caller's wait again.
   */
  async waitForTotals(tx: Tx, take: () => Promise<void>): Promise<void> {
    await tx.execute(sql`
      SELECT
        set_config('lock_timeout', ${LOCK_WAIT}, TRUE)
    `);
    await this.takeInTime('totals', take);
  }

  private async lockAlone(tx: Tx, lock: LockName, key: number): Promise<void> {
    await this.lockInTime(
      tx,
      lock,
      sql`
        SELECT
          pg_advisory_xact_lock(${key})::text AS locked
        FROM
          limited
        WHERE
          limited.wait IS NOT NULL
      `,
    );
  }

  /**
   * Takes a lock in one statement: the wait is limited, `take` locks, and the caller's own wait is
   * set again. PostgreSQL orders the parts of a statement only by what each reads, so each part
   * reads the one before it: `take` has to read `limited` and answer exactly one row, `locked`.
   */
  private async lockInTime<T>(
    tx: Tx,
    lock: LockName,
    take: SQL,
  ): Promise<T | null | undefined> {
    const { rows } = await this.takeInTime(lock, () =>
      tx.execute<{ readonly locked: T | null }>(sql`
        WITH
          caller AS MATERIALIZED (
            SELECT
              current_setting('lock_timeout') AS wait
          ),
          limited AS MATERIALIZED (
            SELECT
              set_config('lock_timeout', ${LOCK_WAIT}, TRUE) AS wait
            FROM
              caller
            WHERE
              caller.wait IS NOT NULL
          ),
          taken AS MATERIALIZED (${take})
        SELECT
          taken.locked,
          set_config('lock_timeout', caller.wait, TRUE)
        FROM
          taken
          CROSS JOIN caller
      `),
    );
    return rows[0]?.locked;
  }

  private async takeInTime<T>(
    lock: LockName,
    take: () => Promise<T>,
  ): Promise<T> {
    try {
      return await take();
    } catch (error) {
      throw readDatabaseFailure(error)?.kind === 'lock_timeout'
        ? new LockWaitOver(lock, error)
        : error;
    }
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
