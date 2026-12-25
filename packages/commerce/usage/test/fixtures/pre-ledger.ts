// Seeds a database migrated to 0018 (before Usage kept its ledger) with raw SQL, under every check the
// old schema made, so migration 0019 is proved on rows that could exist. Nothing here calls Usage.
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

const DIGEST = 'd'.repeat(64);
/** 00:30 on 2026-06-15 in Vilnius, still the day before in UTC. */
const CREATED = '2026-06-14T21:30:00Z';

export interface OldLedger {
  readonly accountId: string;
  /** Open under a cap of 1,000, bound to a run. */
  readonly openId: string;
  /** Closed, with its one call settled. */
  readonly closedId: string;
  /** The calls of the open operation, 300 reserved for each. */
  readonly settledId: string;
  readonly uncertainId: string;
  readonly reservedId: string;
}

function lifetime(
  key: string,
  limitMicrousd: string,
): { key: string; limitMicrousd: string; window: { kind: string } } {
  return { key, limitMicrousd, window: { kind: 'lifetime' } };
}

/** The platform's latest policy: a lifetime and a day limit, and one of a single route. */
const PLATFORM_RULES = [
  lifetime('lifetime', '1000000'),
  {
    key: 'day',
    limitMicrousd: '500000',
    window: { kind: 'local_day', zone: 'Europe/Vilnius' },
  },
  { ...lifetime('route', '1'), selector: { routeId: 'r' } },
];

async function seedPolicy(
  db: Client,
  laneId: string,
  accountId: string,
): Promise<void> {
  const account = [lifetime('sponsored-lifetime', '20000')];
  for (const [kind, key, revision, rules] of [
    ['platform', 'platform', 1, [lifetime('lifetime', '5')]],
    ['platform', 'platform', 2, PLATFORM_RULES],
    ['account', accountId, 1, account],
    ['story', 'story-1', 1, account],
  ] as const) {
    await db.query(
      `
        INSERT INTO
          usage_policy_revision (
            lane_id,
            scope_kind,
            scope_key,
            revision,
            rules,
            digest,
            actor_id,
            evidence_digest,
            created_at
          )
        VALUES
          ($1, $2, $3, $4, $5, $6, 'operator', $6, $7)
      `,
      [laneId, kind, key, revision, JSON.stringify(rules), DIGEST, CREATED],
    );
  }
}

/** An operation of the live lane; a closed one says why it was. */
async function seedOperation(
  db: Client,
  of: { readonly laneId: string; readonly accountId: string },
  closed: boolean,
): Promise<string> {
  const id = randomUUID();
  await db.query(
    `
      INSERT INTO
        usage_operation (
          id,
          task_namespace,
          task_id,
          account_id,
          lane_id,
          actor_id,
          beneficiary_user_id,
          purpose,
          story_id,
          capability,
          route_id,
          route_version,
          provider_id,
          model_id,
          price_digest,
          admission_digest,
          scope_revisions,
          execution_binding,
          cap_microusd,
          max_physical_dispatches,
          expires_at,
          created_at,
          closed_to_new_at,
          close_reason,
          close_digest,
          run_binding_version,
          run_namespace,
          run_workflow_id,
          run_id,
          run_bound_at
        )
      VALUES
        (
          $1::uuid,
          'story-play',
          $1::text,
          $2,
          $3,
          'user-1',
          'user-1',
          'opening',
          'story-1',
          'play',
          'route',
          '1',
          'openrouter',
          'model-a',
          $4,
          $4,
          '[]',
          '{}',
          1000,
          3,
          '2030-01-01',
          $5,
          $6::timestamptz,
          CASE
            WHEN $6 IS NOT NULL THEN 'done'
          END,
          CASE
            WHEN $6 IS NOT NULL THEN $4
          END,
          1,
          'default',
          'wf',
          'run',
          $5
        )
    `,
    [id, of.accountId, of.laneId, DIGEST, CREATED, closed ? CREATED : null],
  );
  return id;
}

/** A call of 300: reserved, sent with no known outcome, or settled at `usd` with its final record. */
async function seedAttempt(
  db: Client,
  of: { readonly laneId: string; readonly operationId: string },
  ordinal: number,
  outcome: 'reserved' | 'uncertain' | { readonly usd: string },
): Promise<string> {
  const id = randomUUID();
  const sentAt = outcome === 'reserved' ? null : CREATED;
  await db.query(
    `
      INSERT INTO
        usage_attempt (
          id,
          operation_id,
          lane_id,
          logical_attempt_id,
          physical_dispatch_key,
          execution_binding,
          wire_digest,
          quote_digest,
          quote_evidence,
          reserved_microusd,
          ordinal,
          created_at,
          quote_expires_at,
          state,
          dispatch_committed_at,
          permit_expires_at
        )
      VALUES
        (
          $1::uuid,
          $2,
          $3,
          '1',
          $1::text,
          '{}',
          $4,
          $4,
          '{}',
          300,
          $5,
          $6,
          $6,
          $7,
          $8,
          $8
        )
    `,
    [
      id,
      of.operationId,
      of.laneId,
      DIGEST,
      ordinal,
      CREATED,
      outcome === 'reserved' ? 'reserved' : 'uncertain',
      sentAt,
    ],
  );
  if (typeof outcome === 'object') {
    const observationId = randomUUID();
    const measurements = [
      { state: 'known', name: 'input_tokens', value: '1200' },
      { state: 'unavailable', name: 'output_tokens' },
    ];
    await db.query(
      `
        INSERT INTO
          usage_observation (
            id,
            attempt_id,
            kind,
            evidence,
            digest,
            actor_id,
            source,
            observed_at,
            requires_hold
          )
        VALUES
          (
            $1,
            $2,
            'final_charge',
            $3,
            $4,
            'worker',
            'runtime',
            $5,
            false
          )
      `,
      [observationId, id, JSON.stringify({ measurements }), DIGEST, CREATED],
    );
    await db.query(
      `
        UPDATE usage_attempt
        SET
          state = 'settled',
          actual_usd = $2,
          final_observation_id = $3,
          finalized_at = $4,
          effect_issuer = 'openrouter',
          billing_namespace = 'acct',
          provider_effect_id = 'gen-' || id
        WHERE
          id = $1
      `,
      [id, outcome.usd, observationId, CREATED],
    );
  }
  return id;
}

/** One account with its limits, an open operation of three calls and a closed one. */
export async function seedOldLedger(db: Client): Promise<OldLedger> {
  const laneId = randomUUID();
  const accountId = randomUUID();
  await db.query(
    `
      INSERT INTO
        usage_lane (
          id,
          issuer,
          billing_namespace,
          transport,
          mode,
          revision,
          last_resume_revision,
          route_approvals,
          changed_at
        )
      VALUES
        (
          $1,
          'openrouter',
          'acct',
          'live',
          'live_enabled',
          1,
          0,
          '[]',
          $2
        )
    `,
    [laneId, CREATED],
  );
  await db.query(
    `
      INSERT INTO
        usage_account (
          id,
          account_key,
          owner_user_id,
          enabled,
          revision,
          created_at
        )
      VALUES
        ($1, 'key', 'user-1', true, 1, $2)
    `,
    [accountId, CREATED],
  );
  await seedPolicy(db, laneId, accountId);
  const openId = await seedOperation(db, { laneId, accountId }, false);
  const closedId = await seedOperation(db, { laneId, accountId }, true);
  const open = { laneId, operationId: openId };
  const closed = { laneId, operationId: closedId };
  await seedAttempt(db, closed, 1, { usd: '0.0005' });
  return {
    accountId,
    openId,
    closedId,
    settledId: await seedAttempt(db, open, 1, { usd: '0.0001234' }),
    uncertainId: await seedAttempt(db, open, 2, 'uncertain'),
    reservedId: await seedAttempt(db, open, 3, 'reserved'),
  };
}
