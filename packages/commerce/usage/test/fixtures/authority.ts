// Fixture-only trusted composition for the Usage custody suite: a protected authority schema
// (not part of the application registry), the private trusted seams, deterministic synthetic
// data builders and a fake synchronous physical-send counter. No provider, SDK or network.
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Database } from '@offscreen/db';
import {
  executeAdminCommand,
  policyDigest,
  type OperatorAuthority,
} from '../../src/admin.js';
import {
  consumePermit,
  type ConsumeResult,
  type DispatchPermit,
} from '../../src/dispatch.js';
import { type Tx } from '../../src/db/queries.js';
import type {
  CurrentAdmissionResult,
  TrustedContext,
} from '../../src/operations.js';
import {
  canonicalDigest,
  type Admission,
  type AttemptBinding,
  type MoneyRule,
  type Observation,
  type Quote,
  type ScopeRevision,
} from '../../src/schemas.js';
import type {
  Correlation,
  TrustedEvidenceSource,
} from '../../src/settlement.js';
import {
  FX_OPERATOR,
  FX_OWNER,
  FX_RUNTIME,
  urlFor,
  withClient,
  type FixtureAdmin,
  type Profile,
} from './postgres.js';

export const sha = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');
export const AUTH = 'usage_fx_authority';
export const OPERATOR_ID = 'operator-1';
export const ISSUER = 'synthetic-issuer';
export const NAMESPACE = 'synthetic-billing';
export const ROUTE = {
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
} as const;
export const PRICE = sha('synthetic-price');

/* ---------- Protected fixture-only authority schema ---------- */

export async function createAuthoritySchema(profile: Profile): Promise<void> {
  // The schema belongs in the owned database, not the bootstrap one the admin client is on.
  await withClient(
    urlFor(profile.admin, 'postgres', profile.admin.password, profile.db),
    (c) => c.query(`CREATE SCHEMA ${AUTH} AUTHORIZATION ${FX_OWNER}`),
  );
  await withClient(profile.urlOf(FX_OWNER), async (c) => {
    await c.query(`
      CREATE TABLE ${AUTH}.actor_root (actor_id text PRIMARY KEY, active boolean NOT NULL, revision bigint NOT NULL, lock_marker int NOT NULL DEFAULT 0);
      CREATE TABLE ${AUTH}.payer_root (account_id uuid PRIMARY KEY, owner_user_id text NOT NULL, active boolean NOT NULL, revision bigint NOT NULL, lock_marker int NOT NULL DEFAULT 0);
      CREATE TABLE ${AUTH}.resource_root (story_id text PRIMARY KEY, owner_user_id text NOT NULL, active boolean NOT NULL, revision bigint NOT NULL, lock_marker int NOT NULL DEFAULT 0);
      CREATE TABLE ${AUTH}.ent_root (account_id uuid PRIMARY KEY, active boolean NOT NULL, revision bigint NOT NULL, valid_until timestamptz NOT NULL, lock_marker int NOT NULL DEFAULT 0);
      CREATE TABLE ${AUTH}.ent_route (account_id uuid NOT NULL REFERENCES ${AUTH}.ent_root, capability text NOT NULL, route_id text NOT NULL, route_version text NOT NULL, provider_id text NOT NULL, model_id text NOT NULL, price_digest text NOT NULL, PRIMARY KEY (account_id, route_id));
      GRANT USAGE ON SCHEMA ${AUTH} TO ${FX_RUNTIME}, ${FX_OPERATOR};
      GRANT SELECT ON ALL TABLES IN SCHEMA ${AUTH} TO ${FX_RUNTIME}, ${FX_OPERATOR};
      GRANT UPDATE (lock_marker) ON ${AUTH}.actor_root, ${AUTH}.payer_root, ${AUTH}.resource_root, ${AUTH}.ent_root TO ${FX_RUNTIME}, ${FX_OPERATOR};
    `);
  });
}

export interface AuthorityFacts {
  readonly actorId: string;
  readonly accountId: string;
  readonly beneficiaryUserId: string;
  readonly storyId: string | null;
  readonly validForMinutes: number;
}

/** Only the fixture owner mutates real authority facts. */
export async function seedAuthority(
  profile: Profile,
  facts: AuthorityFacts,
): Promise<void> {
  await withClient(profile.urlOf(FX_OWNER), async (c) => {
    await c.query(`INSERT INTO ${AUTH}.actor_root VALUES ($1, true, 1, 0)`, [
      facts.actorId,
    ]);
    await c.query(
      `INSERT INTO ${AUTH}.payer_root VALUES ($1, $2, true, 1, 0)`,
      [facts.accountId, facts.beneficiaryUserId],
    );
    if (facts.storyId !== null) {
      await c.query(
        `INSERT INTO ${AUTH}.resource_root VALUES ($1, $2, true, 1, 0)`,
        [facts.storyId, facts.beneficiaryUserId],
      );
    }
    await c.query(
      `INSERT INTO ${AUTH}.ent_root VALUES ($1, true, 1, now() + make_interval(mins => $2), 0)`,
      [facts.accountId, facts.validForMinutes],
    );
    await c.query(
      `INSERT INTO ${AUTH}.ent_route VALUES ($1, 'chat', $2, $3, $4, $5, $6)`,
      [
        facts.accountId,
        ROUTE.routeId,
        ROUTE.routeVersion,
        ROUTE.providerId,
        ROUTE.modelId,
        PRICE,
      ],
    );
  });
}

/** Writer in its own owner connection; takes the same ordered key locks as the callback. */
export class OwnerWriter {
  private constructor(private readonly client: Client) {}
  static async begin(
    profile: Profile,
    applicationName: string,
    keys: readonly string[] = [],
  ): Promise<OwnerWriter> {
    const client = new Client({
      connectionString: profile.urlOf(
        FX_OWNER,
        `?application_name=${applicationName}`,
      ),
    });
    await client.connect();
    const writer = new OwnerWriter(client);
    await client.query('BEGIN');
    for (const key of keys) {
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [key],
      );
    }
    return writer;
  }
  query(text: string, values: unknown[] = []): Promise<unknown> {
    return this.client.query(text, values);
  }
  async commit(): Promise<void> {
    await this.client.query('COMMIT');
    await this.client.end();
  }
}

export const lockKey = (
  kind: 'actor' | 'payer' | 'resource' | 'ent',
  id: string,
): string => `${kind}:${id}`;

export interface Authority extends TrustedContext {
  /** One-shot barrier run after all locks and reads, before the answer is returned. */
  afterLock: ((tx: Tx) => Promise<void>) | undefined;
  calls: number;
}

interface CurrentRow {
  active: boolean;
  owner?: string | undefined;
}

/** Locks actor, payer, resource, ENT roots in order (advisory key incl. absence, then row), reads after lock. */
export function createAuthority(): Authority {
  const authority: Authority = {
    afterLock: undefined,
    calls: 0,
    async checkCurrentAdmission(
      tx: Tx,
      admission: Admission,
    ): Promise<CurrentAdmissionResult> {
      authority.calls += 1;
      await tx.execute(sql`set local lock_timeout = '8s'`);
      const roots: Array<[string, string]> = [
        ['actor', admission.actorId],
        ['payer', admission.accountId],
        ...(admission.storyId === null
          ? []
          : ([['resource', admission.storyId]] as Array<[string, string]>)),
        ['ent', admission.accountId],
      ];
      for (const [kind, id] of roots) {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`${kind}:${id}`}, 0))`,
        );
      }
      const one = async (
        table: string,
        key: string,
        id: string,
      ): Promise<CurrentRow | undefined> => {
        const r = await tx.execute<{ active: boolean; owner: string | null }>(
          sql.raw(
            `select active, ${table === 'actor_root' || table === 'ent_root' ? 'null::text' : 'owner_user_id'} as owner from ${AUTH}.${table} where ${key} = '${id.replace(/'/g, "''")}' for update`,
          ),
        );
        const row = r.rows[0];
        return row === undefined
          ? undefined
          : { active: row.active, owner: row.owner ?? undefined };
      };
      const actor = await one('actor_root', 'actor_id', admission.actorId);
      const payer = await one('payer_root', 'account_id', admission.accountId);
      const resource =
        admission.storyId === null
          ? { active: true, owner: admission.beneficiaryUserId }
          : await one('resource_root', 'story_id', admission.storyId);
      const ent = await one('ent_root', 'account_id', admission.accountId);
      if (!actor?.active) {
        return { ok: false, reason: 'actor' };
      }
      if (!payer?.active || payer.owner !== admission.beneficiaryUserId) {
        return { ok: false, reason: 'payer' };
      }
      if (!resource?.active || resource.owner !== admission.beneficiaryUserId) {
        return { ok: false, reason: 'resource' };
      }
      if (!ent?.active) {
        return { ok: false, reason: 'ent' };
      }
      const route = await tx.execute<{
        capability: string;
        price_digest: string;
        valid_until: string;
      }>(sql`
        select r.capability, r.price_digest,
               to_char(e.valid_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as valid_until
        from ${sql.raw(AUTH)}.ent_route r join ${sql.raw(AUTH)}.ent_root e using (account_id)
        where r.account_id = ${admission.accountId}::uuid and r.route_id = ${admission.routeId}
          and r.route_version = ${admission.routeVersion} and r.provider_id = ${admission.providerId}
          and r.model_id = ${admission.modelId}`);
      const granted = route.rows[0];
      if (granted === undefined) {
        return { ok: false, reason: 'route' };
      }
      const scopes: Array<[string, string]> = [
        ['platform', 'platform'],
        ['account', admission.accountId],
      ];
      const vector: ScopeRevision[] = [];
      for (const [scopeKind, scopeKey] of scopes) {
        const p = await tx.execute<{ revision: string; digest: string }>(sql`
          select revision::text, digest from usage_policy_revision
          where lane_id = ${admission.laneId}::uuid
            and scope_kind = ${scopeKind} and scope_key = ${scopeKey} order by revision desc limit 1`);
        const latest = p.rows[0];
        if (latest !== undefined) {
          vector.push({
            scopeKind: scopeKind as ScopeRevision['scopeKind'],
            scopeKey,
            revision: latest.revision,
            digest: latest.digest,
          });
        }
      }
      const hook = authority.afterLock;
      authority.afterLock = undefined;
      if (hook !== undefined) {
        await hook(tx);
      }
      return {
        ok: true,
        current: {
          version: 1,
          transport: 'scripted' as const,
          accountId: admission.accountId,
          actorId: admission.actorId,
          beneficiaryUserId: admission.beneficiaryUserId,
          purpose: admission.purpose,
          storyId: admission.storyId,
          capability: granted.capability,
          routeId: admission.routeId,
          routeVersion: admission.routeVersion,
          providerId: admission.providerId,
          modelId: admission.modelId,
          priceDigest: granted.price_digest,
          scopeRevisions: vector,
          validUntil: granted.valid_until,
          evidenceDigest: sha(`authority:${admission.accountId}`),
        },
      };
    },
  };
  return authority;
}

/** Protected-operator check: only the fixture operator may run commands. */
export const operatorAuthority: OperatorAuthority = {
  async authorize(_tx, request) {
    return request.operatorId === OPERATOR_ID ? { ok: true } : { ok: false };
  },
};

export const evidenceSource: TrustedEvidenceSource = {
  async authenticate() {
    return { ok: true };
  },
};

/* ---------- Synthetic world and builders ---------- */

export interface World {
  readonly laneId: string;
  readonly accountId: string;
  readonly actorId: string;
  readonly beneficiaryUserId: string;
  readonly storyId: string | null;
  readonly scopeRevisions: ScopeRevision[];
}

export const LIFETIME = (key: string, limit: string): MoneyRule => ({
  key,
  limitMicrousd: limit,
  window: { kind: 'lifetime' },
});
export const LOCAL_DAY = (key: string, limit: string): MoneyRule => ({
  key,
  limitMicrousd: limit,
  window: { kind: 'local_day', zone: 'Europe/Vilnius' },
});

let commandCounter = 0;
const evidenceDigest = (): string =>
  sha(`command:${(commandCounter += 1)}:${randomUUID()}`);

export interface WorldOptions {
  readonly platformLifetime: string;
  readonly accountLifetime: string;
  readonly storyId?: string | null;
  readonly laneId?: string;
  readonly createLane?: boolean;
}

/** Operator commands: lane, routes, account, policies, resume. Returns the exact scope vector. */
export async function setupWorld(
  profile: Profile,
  operatorDb: Database['db'],
  options: WorldOptions,
  existing?: { laneId: string },
): Promise<World> {
  const laneId = existing?.laneId ?? randomUUID();
  const accountId = randomUUID();
  const base = { operatorId: OPERATOR_ID, reason: 'fixture' };
  const run = async (
    command: Record<string, unknown>,
  ): Promise<string | null> => {
    const result = await executeAdminCommand(operatorDb, operatorAuthority, {
      ...base,
      evidenceDigest: evidenceDigest(),
      ...command,
    });
    if (result.status !== 'applied') {
      throw new Error(
        `fixture command ${String(command.kind)} -> ${result.status} ${JSON.stringify(result)}`,
      );
    }
    return result.resultRevision;
  };
  if (existing === undefined) {
    await run({
      kind: 'create_lane',
      commandId: laneId,
      issuer: ISSUER,
      billingNamespace: NAMESPACE,
    });
    await run({
      kind: 'configure_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ ...ROUTE }],
      disable: false,
    });
  }
  await run({
    kind: 'create_account',
    commandId: accountId,
    accountKey: `acct-${accountId}`,
    ownerUserId: 'user-1',
    laneId,
  });
  await run({
    kind: 'control_account',
    commandId: randomUUID(),
    accountId,
    laneId,
    expectedRevision: '1',
    enabled: true,
  });
  const platformRules = [
    LIFETIME('p-life', options.platformLifetime),
    LOCAL_DAY('p-day', options.platformLifetime),
  ];
  const accountRules = [LIFETIME('a-life', options.accountLifetime)];
  const vector: ScopeRevision[] = [];
  const platformRevision = await currentPolicyRevision(
    profile,
    laneId,
    'platform',
    'platform',
  );
  const platformRules2 =
    platformRevision === 0n ? platformRules : platformRules;
  if (platformRevision === 0n) {
    await run({
      kind: 'publish_policy',
      commandId: randomUUID(),
      laneId,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: platformRules2,
    });
  }
  const platformNow = BigInt(
    (
      await currentPolicyRevision(profile, laneId, 'platform', 'platform')
    ).toString(),
  );
  vector.push({
    scopeKind: 'platform',
    scopeKey: 'platform',
    revision: platformNow.toString(),
    digest: await storedDigest(profile, laneId, 'platform', 'platform'),
  });
  await run({
    kind: 'publish_policy',
    commandId: randomUUID(),
    laneId,
    scopeKind: 'account',
    scopeKey: accountId,
    expectedRevision: '0',
    rules: accountRules,
  });
  vector.push({
    scopeKind: 'account',
    scopeKey: accountId,
    revision: '1',
    digest: policyDigest('account', accountId, 1n, accountRules),
  });
  if (existing === undefined) {
    await run({
      kind: 'resume_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '2',
    });
  }
  const world: World = {
    laneId,
    accountId,
    actorId: `actor-${accountId}`,
    beneficiaryUserId: 'user-1',
    storyId: options.storyId ?? null,
    scopeRevisions: vector,
  };
  await seedAuthority(profile, {
    actorId: world.actorId,
    accountId,
    beneficiaryUserId: 'user-1',
    storyId: world.storyId,
    validForMinutes: 120,
  });
  return world;
}

async function currentPolicyRevision(
  profile: Profile,
  laneId: string,
  kind: string,
  key: string,
): Promise<bigint> {
  return withClient(profile.urlOf(FX_OPERATOR), async (c) =>
    BigInt(
      (
        await c.query(
          `SELECT coalesce(max(revision), 0)::text AS r FROM usage_policy_revision WHERE lane_id = $1 AND scope_kind = $2 AND scope_key = $3`,
          [laneId, kind, key],
        )
      ).rows[0].r,
    ),
  );
}
async function storedDigest(
  profile: Profile,
  laneId: string,
  kind: string,
  key: string,
): Promise<string> {
  return withClient(
    profile.urlOf(FX_OPERATOR),
    async (c) =>
      (
        await c.query(
          `SELECT digest FROM usage_policy_revision WHERE lane_id = $1 AND scope_kind = $2 AND scope_key = $3 ORDER BY revision DESC LIMIT 1`,
          [laneId, kind, key],
        )
      ).rows[0].digest,
  );
}

export function admissionFor(
  world: World,
  taskId: string,
  capMicrousd: string,
  over: Partial<Admission> = {},
): Admission {
  return {
    version: 1,
    taskNamespace: 'fx-task',
    taskId,
    accountId: world.accountId,
    laneId: world.laneId,
    actorId: world.actorId,
    beneficiaryUserId: world.beneficiaryUserId,
    purpose: 'fixture-purpose',
    storyId: world.storyId,
    capability: 'chat',
    ...ROUTE,
    priceDigest: PRICE,
    scopeRevisions: world.scopeRevisions,
    executionInvocationId: randomUUID(),
    capMicrousd,
    maxPhysicalDispatches: 4,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    ...over,
  };
}

export interface AttemptInputs {
  readonly binding: AttemptBinding;
  readonly quote: Quote;
  readonly wire: Uint8Array;
  readonly deadline: string;
}

export function attemptInputs(
  admission: Admission,
  operationId: string,
  n: number,
  boundMicrousd: string,
  nativeUnits: Quote['nativeUnitMaxima'] = [],
): AttemptInputs {
  const wire = new TextEncoder().encode(
    `synthetic-wire:${admission.taskId}:${n}`,
  );
  const bytesDigest = createHash('sha256').update(wire).digest('hex');
  const execution = {
    executionInvocationId: admission.executionInvocationId,
    method: 'POST',
    endpoint: 'https://synthetic.invalid/v1',
    headerDigest: sha('headers'),
    bytesDigest,
  };
  const quote: Quote = {
    version: 1,
    currency: 'USD',
    priceDigest: PRICE,
    routeId: ROUTE.routeId,
    routeVersion: ROUTE.routeVersion,
    issuer: ISSUER,
    billingNamespace: NAMESPACE,
    boundMicrousd,
    expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    nativeUnitMaxima: nativeUnits,
    wireDigest: bytesDigest,
    executionBinding: execution,
  };
  const deadline = new Date(Date.now() + 10 * 60_000).toISOString();
  const binding: AttemptBinding = {
    taskNamespace: admission.taskNamespace,
    taskId: admission.taskId,
    operationId,
    logicalAttemptId: `logical-${n}`,
    physicalDispatchKey: `phys-${admission.taskId}-${n}`,
    execution,
    routeId: ROUTE.routeId,
    routeVersion: ROUTE.routeVersion,
    priceDigest: PRICE,
    issuer: ISSUER,
    billingNamespace: NAMESPACE,
    quoteDigest: canonicalDigest(quote),
    deadline,
  };
  return { binding, quote, wire, deadline };
}

export const correlationOf = (binding: AttemptBinding): Correlation => ({
  operationId: binding.operationId,
  physicalDispatchKey: binding.physicalDispatchKey,
  logicalAttemptId: binding.logicalAttemptId,
  executionInvocationId: binding.execution.executionInvocationId,
  routeId: binding.routeId,
  issuer: binding.issuer,
  billingNamespace: binding.billingNamespace,
});

export interface ObservationOptions {
  readonly kind?: Observation['kind'];
  readonly amount: string | null;
  readonly effectId: string | null;
  readonly final?: boolean;
  readonly source?: Observation['source'];
  readonly actorId?: string;
  readonly measurements?: Observation['evidence']['measurements'];
  readonly tag?: string;
  readonly routeId?: string;
}

export function observationFor(
  binding: AttemptBinding,
  o: ObservationOptions,
): Observation {
  const c = correlationOf(binding);
  const source = o.source ?? 'guard';
  return {
    kind: o.kind ?? 'final_charge',
    evidence: {
      version: 1,
      operationId: c.operationId,
      physicalDispatchKey: c.physicalDispatchKey,
      logicalAttemptId: c.logicalAttemptId,
      executionInvocationId: c.executionInvocationId,
      routeId: o.routeId ?? c.routeId,
      issuer: c.issuer,
      billingNamespace: c.billingNamespace,
      providerEffectId: o.effectId,
      amountLexeme: o.amount,
      final: o.final ?? true,
      measurements: o.measurements ?? [],
      evidenceDigest: sha(
        `${binding.physicalDispatchKey}|${o.kind ?? 'final'}|${o.amount}|${o.effectId}|${o.tag ?? ''}`,
      ),
    },
    actorId: o.actorId ?? (source === 'operator' ? OPERATOR_ID : 'guard-1'),
    source,
    observedAt: new Date().toISOString(),
    requiresHold: false,
    holdLaneRevision: null,
  };
}

/* ---------- Fake physical send ---------- */

/** Increments synchronously right after a successful private consume; no await, no network. */
export class FakeSender {
  count = 0;
  send(
    permit: DispatchPermit,
    binding: AttemptBinding,
    signal: AbortSignal,
    wire: Uint8Array,
  ): ConsumeResult {
    const result = consumePermit(permit, binding, signal, wire);
    if (result.status === 'consumed') {
      this.count += 1;
    }
    return result;
  }
}

/* ---------- Independent authoritative readback ---------- */

export interface Counts {
  operations: number;
  attempts: number;
  observations: number;
  actions: number;
  permits: number;
}

export async function readCounts(
  admin: FixtureAdmin,
  db: string,
  url: string,
): Promise<Counts> {
  void admin;
  void db;
  return withClient(url, async (c) => {
    const n = async (q: string) => Number((await c.query(q)).rows[0].n);
    return {
      operations: await n('SELECT count(*)::int n FROM usage_operation'),
      attempts: await n('SELECT count(*)::int n FROM usage_attempt'),
      observations: await n('SELECT count(*)::int n FROM usage_observation'),
      actions: await n('SELECT count(*)::int n FROM usage_admin_action'),
      permits: await n(
        `SELECT count(*)::int n FROM usage_attempt WHERE dispatch_committed_at IS NOT NULL`,
      ),
    };
  });
}
