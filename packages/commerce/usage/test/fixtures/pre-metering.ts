// Seeds a database migrated to 0027 (before metering) with raw SQL, as the old schema held it, so
// the metering migration can be proved on data. Nothing here calls Usage's functions.
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

export interface OldAttempt {
  readonly provider: string;
  readonly source?: string;
  readonly item?: string;
  readonly state: 'reserved' | 'authorized' | 'settled' | 'released';
  readonly amount: bigint;
  /** Micro-USD of a settled attempt. */
  readonly cost?: bigint;
  readonly effectId?: string;
  /** A cost reported before it settled and only kept: the call was held for a conflicting identity. */
  readonly keptCost?: bigint;
  readonly flag?: 'unknown_outcome' | 'overrun';
}

export interface OldOperation {
  readonly accountId: string;
  readonly mode: 'scripted' | 'live';
  readonly cap: bigint;
  readonly closed: boolean;
  readonly outcome?: 'delivered' | 'failed';
  readonly openedDay?: string;
  readonly attempts?: readonly OldAttempt[];
}

export async function seedAccount(db: Client): Promise<string> {
  const id = randomUUID();
  await db.query(
    `
      INSERT INTO
        usage_account (id, user_id, enabled)
      VALUES
        ($1, $2, true)
    `,
    [id, `user-${id}`],
  );
  return id;
}

/** An operation with its attempts; settled and reserved are the sums the old code kept. */
export async function seedOperation(
  db: Client,
  op: OldOperation,
): Promise<{ operationId: string; attemptIds: string[] }> {
  const attempts = op.attempts ?? [];
  const settled = attempts.reduce((n, a) => n + (a.cost ?? 0n), 0n);
  const reserved = attempts
    .filter((a) => a.state === 'reserved' || a.state === 'authorized')
    .reduce((n, a) => n + a.amount, 0n);
  const operationId = randomUUID();
  await db.query(
    `
      INSERT INTO
        usage_operation (
          id,
          task_key,
          mode,
          account_id,
          cap_microusd,
          max_attempts,
          deadline,
          actor_id,
          purpose,
          story_id,
          opened_at,
          opened_day,
          closed_at,
          outcome,
          settled_microusd,
          reserved_microusd,
          attempt_count
        )
      VALUES
        (
          $1,
          $2,
          $3,
          $4,
          $5,
          5,
          '2030-01-01',
          'actor',
          'opening',
          'story-1',
          now(),
          $6,
          CASE
            WHEN $7 THEN now()
          END,
          $8,
          $9,
          $10,
          $11
        )
    `,
    [
      operationId,
      `task/${operationId}`,
      op.mode,
      op.accountId,
      op.cap,
      op.openedDay ?? '2026-06-14',
      op.closed,
      op.closed ? (op.outcome ?? 'delivered') : null,
      settled,
      reserved,
      attempts.length,
    ],
  );
  const attemptIds: string[] = [];
  for (const [i, a] of attempts.entries()) {
    const id = randomUUID();
    attemptIds.push(id);
    await db.query(
      `
        INSERT INTO
          usage_attempt (
            id,
            operation_id,
            attempt_key,
            source,
            provider,
            item,
            amount_microusd,
            state,
            effect_id,
            cost_usd,
            cost_microusd,
            measurements
          )
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `,
      [
        id,
        operationId,
        `call-${String(i)}`,
        a.source ?? 'llm',
        a.provider,
        a.item ?? 'model-a',
        a.amount,
        a.state,
        a.effectId ?? null,
        a.cost === undefined ? null : `0.${a.cost.toString().padStart(6, '0')}`,
        a.cost ?? null,
        a.cost === undefined ? null : JSON.stringify({ input_tokens: 7 }),
      ],
    );
    const records = [
      { cost: a.keptCost, reporter: 'runtime', hoursAgo: 1 },
      {
        cost: a.cost,
        reporter: a.keptCost === undefined ? 'runtime' : 'operator',
      },
    ];
    for (const { cost, reporter, hoursAgo = 0 } of records) {
      if (cost !== undefined) {
        await db.query(
          `
            INSERT INTO
              usage_settlement (
                id,
                attempt_id,
                kind,
                effect_id,
                cost_usd,
                reporter,
                recorded_at
              )
            VALUES
              (
                $1,
                $2,
                'charged',
                $3,
                $4,
                $5,
                now() - make_interval(hours => $6)
              )
          `,
          [
            randomUUID(),
            id,
            a.effectId ?? null,
            `0.${cost.toString().padStart(6, '0')}`,
            reporter,
            hoursAgo,
          ],
        );
      }
    }
    if (a.flag !== undefined) {
      await db.query(
        `
          INSERT INTO
            usage_flag (attempt_id, kind)
          VALUES
            ($1, $2)
        `,
        [id, a.flag],
      );
    }
  }
  return { operationId, attemptIds };
}

/** The old running totals of every operation, by the formula the old code applied. */
export async function seedOldTotals(db: Client): Promise<void> {
  await db.query(`
    INSERT INTO
      usage_total (
        mode,
        account_id,
        day,
        settled_microusd,
        held_microusd
      )
    SELECT
      o.mode,
      payer_day.account_id,
      payer_day.day,
      sum(payer_day.settled),
      sum(payer_day.held)
    FROM
      (
        SELECT
          mode,
          account_id,
          opened_day,
          settled_microusd,
          CASE
            WHEN outcome = 'failed' THEN 0
            ELSE settled_microusd
          END AS account_settled,
          CASE
            WHEN closed_at IS NULL THEN greatest(
              cap_microusd - settled_microusd - reserved_microusd,
              0
            ) + reserved_microusd
            ELSE reserved_microusd
          END AS op_held
        FROM
          usage_operation
      ) o,
      lateral (
        VALUES
          (
            NULL::uuid,
            NULL::date,
            o.settled_microusd,
            o.op_held
          ),
          (
            NULL::uuid,
            o.opened_day,
            o.settled_microusd,
            0::bigint
          ),
          (
            o.account_id,
            NULL::date,
            o.account_settled,
            o.op_held
          ),
          (
            o.account_id,
            o.opened_day,
            o.account_settled,
            0::bigint
          )
      ) AS payer_day (account_id, day, settled, held)
    GROUP BY
      o.mode,
      payer_day.account_id,
      payer_day.day
  `);
}

/** A platform and an account limit with one recorded change each. */
export async function seedLimits(db: Client, accountId: string): Promise<void> {
  for (const [account, window, amount] of [
    [null, 'lifetime', 1_000_000n],
    [null, 'day', 500_000n],
    [accountId, 'lifetime', 20_000n],
  ] as const) {
    const id = randomUUID();
    await db.query(
      `
        INSERT INTO
          usage_limit (
            id,
            mode,
            account_id,
            "window",
            amount_microusd,
            version
          )
        VALUES
          ($1, 'scripted', $2, $3, $4, 2)
      `,
      [id, account, window, amount],
    );
    await db.query(
      `
        INSERT INTO
          usage_limit_change (
            change_id,
            limit_id,
            version,
            previous_microusd,
            amount_microusd,
            operator_id,
            reason
          )
        VALUES
          ($1, $2, 1, NULL, 1, 'op', 'first'),
          ($3, $2, 2, 1, $4, 'op', 'raised')
      `,
      [randomUUID(), id, randomUUID(), amount],
    );
  }
}
