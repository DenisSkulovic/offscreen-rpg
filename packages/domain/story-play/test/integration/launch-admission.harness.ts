// Shared setup of the W6-06 G02 native cases. The code under test runs as the disposable
// composition role; the migrator connection seeds money and reads rows back. Requires
// DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Client } from 'pg';
import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
  type Db,
  type Tx,
} from '@offscreen/db';
import type { Actor } from '@offscreen/document-collections';
import {
  authorizeDispatch,
  bindRun,
  closeOperation,
  financeTransaction,
  observeAttempt,
  reserveAttempt,
  type AttemptBinding,
  type FinanceLock,
  type Observation,
  type Quote,
} from '@offscreen/usage/composition';
import { storyPlayTrustedContext } from '../../src/writing/usage.js';
import { admitDecision } from '../../src/commands/decision.js';
import type { CommandDeps } from '../../src/commands/run-command.js';
import { admitOpeningStart } from '../../src/commands/start-opening.js';
import { admitRetry } from '../../src/commands/retry.js';
import { readOperationStatus } from '../../src/commands/status.js';
import {
  launchStory,
  type LaunchDeps,
  type LaunchResult,
} from '../../src/commands/launch.js';
import {
  quoteCommand,
  quoteLaunch,
  type CommandQuoteRequest,
  type EffectiveSelection,
  type LaunchSelection,
} from '../../src/commands/quotes.js';
import type { QuoteKeyRing } from '../../src/commands/quote-token.js';
import {
  requirePolicyForMode,
  storyPlayRuntime,
} from '../../src/execution/story-authority.js';
import type { ExecutionMode } from '../../src/schemas/selection.js';
import type { WriterAdmissionPolicy } from '../../src/writing/route-policy.js';
import {
  writerAdmissionPolicy,
  type WriterRouteConfiguration,
} from '../../src/writing/route-policy.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { bounded, newProfile, type Pin } from '../fixtures/rows.js';
import { bell, REPO_ROOT } from '../fixtures/starter.js';

const ROLE = 'usage_composition_runtime';
const OPERATOR = 'operator-1';

/** The Story Play set of `usage/test/fixtures/composition-role.ts`. */
const STORY_PLAY_TABLES = [
  'story_play_admission',
  'story_play_attempt',
  'story_play_command',
  'story_play_content',
  'story_play_step',
  'story_play_tool_effect',
  'story_play_working_revision',
  'story_publication',
  'story_publication_at_hand',
  'story_publication_document',
  'story_retained_draft',
  'working_file',
  'working_receipt',
  'working_set',
];

/** What a launch and its status read touch outside Story Play and Usage. */
export const FURTHER_TABLES: readonly string[] = [
  'story',
  'story_member',
  'story_configuration',
  'story_configuration_reference',
  'story_receipt',
  'document_collection',
  'collection_edition',
  'storyteller_profile',
  'storyteller_profile_member',
  'storyteller_profile_revision',
  'storyteller_profile_revision_skill',
  'collection_operation',
  'collection_document',
  'collection_document_version',
  'collection_content',
  'collection_search_text',
  'collection_search_chunk',
];

const USAGE_TABLES = [
  'usage_account',
  'usage_admin_action',
  'usage_attempt',
  'usage_lane',
  'usage_observation',
  'usage_operation',
  'usage_policy_revision',
];

export const ROUTE: WriterRouteConfiguration = {
  transport: 'scripted',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
};
export const POLICY = writerAdmissionPolicy(ROUTE);

export const SCRIPTED_DEV_AUTHORITY = {
  scripted: POLICY,
} satisfies LaunchDeps['authority'];

export const SCRIPTED_DEV_RUNTIME = storyPlayRuntime({
  deployment: 'development-poc',
  scriptedRuntimeConfigured: true,
});

/** One transport entry from launch deps for step and funding helpers in tests. */
export function writerAuthorityForMode(
  deps: LaunchDeps,
  mode: ExecutionMode,
): { readonly policy: WriterAdmissionPolicy } {
  return { policy: requirePolicyForMode(deps.authority, mode) };
}

export const scriptedWriterAuthority = (deps: LaunchDeps) =>
  writerAuthorityForMode(deps, 'scripted');

export const liveWriterAuthority = (deps: LaunchDeps) =>
  writerAuthorityForMode(deps, 'live');

export const KEY_1 = { kid: 'k1', key: Buffer.alloc(32, 1) };
export const KEY_2 = { kid: 'k2', key: Buffer.alloc(32, 2) };
export const KEYS: QuoteKeyRing = { current: KEY_1, previous: [] };

const urlFor = (base: string, user: string, password: string, db?: string) => {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  if (db !== undefined) {
    url.pathname = `/${db}`;
  }
  return url.toString();
};

const open = (url: string, max: number): Database =>
  createDatabase(
    readDatabaseConfig({ DATABASE_URL: url, DB_POOL_MAX: String(max) }),
    () => undefined,
  );

/** The role as the Usage fixture builds it, plus `game_runtime`'s own grants on `further`. */
async function createRole(
  admin: Client,
  tables: readonly string[],
): Promise<void> {
  const mirrored = await admin.query<{ grant: string }>(
    `select format('grant %s on table public.%I to ${ROLE}', privilege_type, table_name) as "grant"
       from information_schema.role_table_grants
      where grantee = 'game_runtime' and table_schema = 'public' and table_name = any($1::text[])
     union all
     select format('grant %s (%I) on table public.%I to ${ROLE}', privilege_type, column_name, table_name)
       from information_schema.column_privileges
      where grantee = 'game_runtime' and table_schema = 'public' and table_name = any($1::text[])
     union all
     select format('grant %s on sequence public.%I to ${ROLE}', p.privilege_type, p.object_name)
       from information_schema.usage_privileges p
       join pg_class seq on seq.relname = p.object_name and seq.relkind = 'S'
        and seq.relnamespace = 'public'::regnamespace
       join pg_depend d on d.objid = seq.oid and d.deptype in ('a', 'i')
       join pg_class tbl on tbl.oid = d.refobjid
      where p.grantee = 'game_runtime' and p.object_type = 'SEQUENCE' and tbl.relname = any($1::text[])`,
    [tables],
  );
  for (const row of mirrored.rows) {
    await admin.query(row.grant);
  }
}

async function usageGrants(admin: Client): Promise<void> {
  for (const text of [
    `grant update (created_at) on usage_account to ${ROLE}`,
    `grant select on ${USAGE_TABLES.join(', ')} to ${ROLE}`,
    `grant insert on usage_operation, usage_attempt, usage_observation to ${ROLE}`,
    `grant update (closed_to_new_at, close_reason, close_digest, run_binding_version, run_namespace, run_workflow_id, run_id, run_bound_at) on usage_operation to ${ROLE}`,
    `grant update (state, effect_issuer, billing_namespace, provider_effect_id, actual_usd, final_observation_id, release_observation_id, finalized_at, permit_expires_at, dispatch_committed_at) on usage_attempt to ${ROLE}`,
  ]) {
    await admin.query(text);
  }
}

type AdminCommand = Record<string, unknown>;
type ExecuteAdmin = (
  db: Db,
  authority: { authorize(): Promise<{ ok: true }> },
  command: AdminCommand,
) => Promise<{ status: string }>;

// Operator commands are private to Usage (no export): the built module is loaded by path.
const { executeAdminCommand } = createRequire(__filename)(
  join(REPO_ROOT, 'packages/commerce/usage/dist/src/admin.js'),
) as { executeAdminCommand: ExecuteAdmin };

export interface Player {
  readonly actor: Actor;
  readonly accountId: string;
  readonly pin: Pin;
}

export interface Quoted {
  readonly launchId: string;
  readonly selection: EffectiveSelection;
  readonly quoteToken: string;
  readonly expiresAt: string;
}

export interface Harness {
  readonly fx: StoryPlayFixture;
  /** The composition-role client the code under test uses. */
  readonly db: Database['db'];
  readonly release: StarterRelease;
  readonly experiencePin: StarterPin;
  /** Errors thrown inside finance bodies, which Usage reports only as a refusal. */
  readonly errors: string[];
  rows<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  /** Row counts of every table a launch may write. */
  counts(): Promise<Record<string, number>>;
  deps(over?: Partial<LaunchDeps>): LaunchDeps;
  /** An enabled payer with a sponsored lifetime allowance, and an own profile. */
  player(allowanceMicrousd?: string): Promise<Player>;
  quote(
    player: Player,
    selection?: Partial<Record<string, unknown>>,
    over?: { ttlSeconds?: number; keys?: QuoteKeyRing },
  ): Promise<Quoted>;
  quotePrepared(
    player: Player,
    over?: { ttlSeconds?: number },
  ): Promise<Quoted>;
  /** Replaces the sponsored lifetime allowance published by `player`. */
  allowance(player: Player, limitMicrousd: string): Promise<void>;
  launch(
    player: Player,
    quoted: Quoted,
    over?: Partial<LaunchDeps>,
    request?: Record<string, unknown>,
  ): Promise<LaunchResult>;
  /** A superuser connection to the fixture database; the caller ends it. */
  superuser(): Promise<Client>;
  /** Waits until the primary clock is past `expiresAt`. */
  expired(expiresAt: string): Promise<void>;
  close(): Promise<void>;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

export async function createHarness(): Promise<Harness> {
  const fx = await provision();
  const database = new URL(fx.migratorUrl).pathname.slice(1);
  const raw = process.env.DB_TEST_ADMIN_URL!;
  const adminUrl = new URL(raw);
  const superUrl = urlFor(
    raw,
    decodeURIComponent(adminUrl.username),
    decodeURIComponent(adminUrl.password),
    database,
  );
  const password = randomBytes(12).toString('hex');
  const admin = new Client({ connectionString: superUrl });
  await admin.connect();
  const migrator = open(fx.migratorUrl, 2);
  const reader = new Client({ connectionString: fx.migratorUrl });
  let comp: Database | undefined;
  let created = false;

  const close = async () => {
    await comp?.close().catch(() => undefined);
    await migrator.close().catch(() => undefined);
    await reader.end().catch(() => undefined);
    await admin.end().catch(() => undefined);
    await fx.cleanup();
    if (!created) {
      return;
    }
    // The database is gone, and with it every grant of the role.
    const bootstrap = new Client({ connectionString: raw });
    await bootstrap.connect();
    try {
      await bootstrap.query(`drop role if exists ${ROLE}`);
    } finally {
      await bootstrap.end();
    }
  };

  try {
    await reader.connect();
    await admin.query(
      `create role ${ROLE} login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${password}'`,
    );
    created = true;
    await admin.query(`grant connect on database ${database} to ${ROLE}`);
    await admin.query(`grant usage on schema public to ${ROLE}`);
    await createRole(admin, [...STORY_PLAY_TABLES, ...FURTHER_TABLES]);
    await usageGrants(admin);
    comp = open(urlFor(fx.migratorUrl, ROLE, password), 8);
    const db = comp.db;
    const { release, pin: experiencePin } = await bell();

    const run = async (command: AdminCommand) => {
      const result = await executeAdminCommand(
        migrator.db,
        { authorize: async () => ({ ok: true }) },
        {
          operatorId: OPERATOR,
          reason: 'fixture',
          evidenceDigest: sha(randomUUID()),
          ...command,
        },
      );
      assert.equal(result.status, 'applied', JSON.stringify(result));
    };
    const laneId = randomUUID();
    await run({
      kind: 'create_lane',
      commandId: laneId,
      issuer: ROUTE.issuer,
      billingNamespace: ROUTE.billingNamespace,
    });
    const { routeId, routeVersion, providerId, modelId } = ROUTE;
    await run({
      kind: 'configure_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ routeId, routeVersion, providerId, modelId }],
      disable: false,
    });
    const lifetime = (key: string, limitMicrousd: string) => ({
      key,
      limitMicrousd,
      window: { kind: 'lifetime' },
    });
    const publish = (
      scopeKind: string,
      scopeKey: string,
      rules: unknown[],
    ): Promise<void> =>
      run({
        kind: 'publish_policy',
        commandId: randomUUID(),
        laneId,
        scopeKind,
        scopeKey,
        expectedRevision: '0',
        rules,
      });
    await publish('platform', 'platform', [
      lifetime('p-life', '1000000000'),
      {
        key: 'p-day',
        limitMicrousd: '1000000000',
        window: { kind: 'local_day', zone: 'Europe/Vilnius' },
      },
    ]);

    let resumed = false;
    const errors: string[] = [];
    const player: Harness['player'] = async (allowance = '1000000') => {
      const userId = `user-${randomUUID()}`;
      const accountId = randomUUID();
      await run({
        kind: 'create_account',
        commandId: accountId,
        accountKey: `acct-${accountId}`,
        ownerUserId: userId,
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
      await publish('account', accountId, [
        lifetime('sponsored-lifetime', allowance),
      ]);
      if (!resumed) {
        await run({
          kind: 'resume_lane',
          commandId: randomUUID(),
          laneId,
          expectedRevision: '2',
        });
        resumed = true;
      }
      return {
        actor: { userId },
        accountId,
        pin: await newProfile(fx.runtime, userId),
      };
    };

    const diagnosed: typeof financeTransaction = (target, body) =>
      financeTransaction(target, async (tx, fin) => {
        try {
          return await body(tx, fin);
        } catch (error) {
          const cause = (error as Error).cause as Error | undefined;
          errors.push(`${(error as Error).message} ${cause?.message ?? ''}`);
          throw error;
        }
      });

    const deps: Harness['deps'] = (over = {}) => ({
      authority: SCRIPTED_DEV_AUTHORITY,
      storyRuntime: SCRIPTED_DEV_RUNTIME,
      keys: KEYS,
      release,
      financeTransaction: diagnosed,
      ...over,
    });

    const quoted = async (
      who: Player,
      selection: LaunchSelection,
      over: { ttlSeconds?: number; keys?: QuoteKeyRing } = {},
    ): Promise<Quoted> => {
      const result = await quoteLaunch(
        db,
        {
          authority: SCRIPTED_DEV_AUTHORITY,
          storyRuntime: SCRIPTED_DEV_RUNTIME,
          keys: over.keys ?? KEYS,
          release,
          ttlSeconds: over.ttlSeconds,
        },
        who.actor,
        selection,
      );
      assert.ok(result.status === 'quoted', JSON.stringify(result));
      return {
        launchId: result.launchId,
        selection: result.effectiveSelection,
        quoteToken: result.quoteToken,
        expiresAt: result.expiresAt,
      };
    };

    const rows: Harness['rows'] = async <T>(
      text: string,
      params: unknown[] = [],
    ) => (await reader.query(text, params)).rows as T[];

    return {
      fx,
      db,
      release,
      experiencePin,
      errors,
      rows,
      async counts() {
        const tables = [
          'story',
          'story_member',
          'story_configuration',
          'story_receipt',
          'document_collection',
          'collection_operation',
          'collection_document_version',
          'story_play_admission',
          'story_play_attempt',
          'story_play_command',
          'story_play_content',
          'story_publication',
          'usage_operation',
          'usage_attempt',
        ];
        const [row] = await rows<Record<string, number>>(
          `select ${tables.map((t) => `(select count(*)::int from ${t}) as ${t}`).join(', ')}`,
        );
        return row!;
      },
      deps,
      player,
      allowance: (who, limitMicrousd) =>
        run({
          kind: 'publish_policy',
          commandId: randomUUID(),
          laneId,
          scopeKind: 'account',
          scopeKey: who.accountId,
          expectedRevision: '1',
          rules: [lifetime('sponsored-lifetime', limitMicrousd)],
        }),
      quote: (who, selection = {}, over) =>
        quoted(
          who,
          {
            kind: 'custom',
            premise: 'A bell under the tide.',
            profilePin: who.pin,
            executionMode: 'scripted',
            ...selection,
          } as LaunchSelection,
          over,
        ),
      quotePrepared: (who, over) =>
        quoted(
          who,
          {
            kind: 'prepared',
            experiencePin,
            executionMode: 'scripted',
            supportedCustomization: { profilePin: who.pin },
          },
          over,
        ),
      launch: (who, q, over, request = {}) =>
        launchStory(db, deps(over), who.actor, {
          launchId: q.launchId,
          selection: q.selection,
          quoteToken: q.quoteToken,
          ...request,
        }),
      async superuser() {
        const client = new Client({ connectionString: superUrl });
        await client.connect();
        return client;
      },
      async expired(expiresAt) {
        for (let i = 0; i < 400; i += 1) {
          const [row] = await rows<{ past: boolean }>(
            'select clock_timestamp() > $1::timestamptz as past',
            [expiresAt],
          );
          if (row!.past) {
            return;
          }
          await new Promise((r) => setTimeout(r, 25));
        }
        assert.fail('the quote did not expire');
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/* ---------- Launches and commands through the funded operations ---------- */

export interface LaunchedRef {
  readonly player: Player;
  readonly launchId: string;
  readonly storyId: string;
  readonly admissionId: string;
  readonly attemptId: string;
}

/** One generated launch, with the ids its command receipt holds. */
export async function launchedRef(
  h: Harness,
  openingPolicy: 'continue' | 'hold' = 'continue',
  player?: Player,
): Promise<LaunchedRef> {
  const who = player ?? (await h.player());
  const q = await h.quote(who);
  const result = await h.launch(
    who,
    q,
    { holdPermitted: async () => true },
    { openingPolicy },
  );
  assert.ok(
    result.status === 'admitted',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  const [row] = await h.rows<{ admissionId: string; attemptId: string }>(
    `select admission_id as "admissionId", attempt_id as "attemptId"
       from story_play_command where actor_user_id = $1 and command_key = $2`,
    [who.actor.userId, q.launchId],
  );
  return {
    player: who,
    launchId: q.launchId,
    storyId: result.storyId,
    ...row!,
  };
}

export type Purpose = CommandQuoteRequest['purpose'];
const ADMIT = {
  decision: admitDecision,
  'opening-start': admitOpeningStart,
  retry: admitRetry,
} as const;

export const commandDeps = (
  h: Harness,
  over: Partial<CommandDeps> = {},
): CommandDeps => ({ ...h.deps(), keys: KEYS, ...over });

/** Quotes now; the returned `send` sends the command. */
export async function quotedCommand(
  h: Harness,
  who: Player,
  storyId: string,
  purpose: Purpose,
  tuple: Record<string, unknown>,
  ttlSeconds?: number,
) {
  const operationId = randomUUID();
  const quote = await quoteCommand(
    h.db,
    {
      authority: h.deps().authority,
      storyRuntime: h.deps().storyRuntime,
      keys: KEYS,
      ttlSeconds,
    },
    who.actor,
    storyId,
    { purpose, commandKey: operationId, tuple },
  );
  assert.ok('quoteToken' in quote, JSON.stringify(quote));
  const request = {
    storyId,
    operationId,
    quoteToken: quote.quoteToken,
    ...tuple,
  };
  const proof = { keys: KEYS, quoteToken: quote.quoteToken };
  return {
    operationId,
    request,
    expiresAt: quote.expiresAt,
    status: () =>
      readOperationStatus(h.db, who.actor, storyId, operationId, proof),
    send: (over: Partial<CommandDeps> = {}) =>
      ADMIT[purpose](h.db, commandDeps(h, over), who.actor, request),
  };
}

export async function committed<T>(
  h: Harness,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(h.db, body);
  assert.ok(result.status === 'committed', JSON.stringify(result));
  return result.value;
}

export const { canonicalDigest } = createRequire(__filename)(
  join(REPO_ROOT, 'packages/commerce/usage/dist/src/schemas.js'),
) as { canonicalDigest(value: unknown): string };

export interface OperationRow {
  id: string;
  task_namespace: string;
  task_id: string;
  execution_binding: { executionInvocationId: string };
  route_id: string;
  route_version: string;
  price_digest: string;
}

/** The Usage operation of one attempt. */
export async function operationOf(
  h: Harness,
  attemptId: string,
): Promise<OperationRow> {
  const [row] = await h.rows<OperationRow>(
    `select o.id, o.task_namespace, o.task_id, o.execution_binding, o.route_id,
            o.route_version, o.price_digest
       from usage_operation o join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [attemptId],
  );
  assert.ok(row);
  return row;
}

/** Closes the attempt's operation to new effects, which a cleared retry needs. */
export async function closeAttemptOperation(
  h: Harness,
  attemptId: string,
): Promise<void> {
  const op = await operationOf(h, attemptId);
  const result = await committed(h, (tx, fin) =>
    closeOperation(
      tx,
      fin,
      {
        executionInvocationId: op.execution_binding.executionInvocationId,
        expectedBindingDigest: canonicalDigest(op.execution_binding),
      },
      op.id,
      'test close',
    ),
  );
  assert.equal(result.status, 'closed', JSON.stringify(result));
}

const RUN = { namespace: 'test', workflowId: 'wf', runId: 'run-1' };

/** One physical dispatch, committed and not yet observed. */
export async function dispatched(
  h: Harness,
  attemptId: string,
  { route = ROUTE, policy = POLICY } = {},
) {
  const op = await operationOf(h, attemptId);
  const execution = {
    executionInvocationId: op.execution_binding.executionInvocationId,
    method: 'POST',
    endpoint: route.endpoint,
    headerDigest: sha('headers'),
    bytesDigest: sha(attemptId),
  };
  const quote: Quote = {
    version: 1,
    currency: 'USD',
    priceDigest: op.price_digest,
    routeId: op.route_id,
    routeVersion: op.route_version,
    issuer: route.issuer,
    billingNamespace: route.billingNamespace,
    boundMicrousd: '2',
    expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    nativeUnitMaxima: [],
    wireDigest: execution.bytesDigest,
    executionBinding: execution,
  };
  const binding: AttemptBinding = {
    taskNamespace: op.task_namespace,
    taskId: op.task_id,
    operationId: op.id,
    logicalAttemptId: 'logical-1',
    physicalDispatchKey: `phys-${attemptId}`,
    execution,
    routeId: op.route_id,
    routeVersion: op.route_version,
    priceDigest: op.price_digest,
    issuer: route.issuer,
    billingNamespace: route.billingNamespace,
    quoteDigest: canonicalDigest(quote),
    deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  const physical = await committed(h, async (tx, fin) => {
    const context = storyPlayTrustedContext(policy, fin);
    const bound = await bindRun(tx, fin, op.id, RUN);
    assert.equal(bound.status, 'bound');
    const reserved = await reserveAttempt(
      tx,
      fin,
      context,
      RUN,
      op.id,
      binding,
      quote,
    );
    assert.ok(reserved.status === 'reserved', JSON.stringify(reserved));
    const authorized = await authorizeDispatch(
      tx,
      fin,
      context,
      RUN,
      reserved.attemptId,
      binding,
      binding.deadline,
    );
    assert.equal(authorized.status, 'dispatchCommitted');
    return reserved.attemptId;
  });

  /** `null` amount is non-final uncertain evidence; otherwise the final charge in USD. */
  const observe = async (
    tx: Tx,
    fin: FinanceLock,
    amount: string | null,
  ): Promise<void> => {
    const observation: Observation = {
      kind: amount === null ? 'uncertain' : 'final_charge',
      evidence: {
        version: 1,
        operationId: op.id,
        physicalDispatchKey: binding.physicalDispatchKey,
        logicalAttemptId: binding.logicalAttemptId,
        executionInvocationId: execution.executionInvocationId,
        routeId: binding.routeId,
        issuer: binding.issuer,
        billingNamespace: binding.billingNamespace,
        providerEffectId: amount === null ? null : `effect-${attemptId}`,
        amountLexeme: amount,
        final: amount !== null,
        measurements: [],
        evidenceDigest: sha(`${attemptId}|${amount}`),
      },
      actorId: 'guard-1',
      source: 'guard',
      observedAt: new Date().toISOString(),
      requiresHold: false,
      holdLaneRevision: null,
    };
    const result = await observeAttempt(
      tx,
      fin,
      { authenticate: async () => ({ ok: true }) },
      RUN,
      physical,
      {
        operationId: op.id,
        physicalDispatchKey: binding.physicalDispatchKey,
        logicalAttemptId: binding.logicalAttemptId,
        executionInvocationId: execution.executionInvocationId,
        routeId: binding.routeId,
        issuer: binding.issuer,
        billingNamespace: binding.billingNamespace,
      },
      observation,
    );
    assert.notEqual(result.status, 'denied', JSON.stringify(result));
  };
  return { observe };
}

/* ---------- Lock overlap ---------- */

const signal = () => {
  let fire!: () => void;
  const fired = new Promise<void>((resolve) => (fire = resolve));
  return { fire, fired };
};

/** Resolves once a backend of this database waits for a lock. */
async function someoneWaits(h: Harness): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const [row] = await h.rows<{ n: number }>(
      `select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`,
    );
    if (row!.n > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail('nothing waited for a lock');
}

/**
 * `holder` runs to the end of its body and keeps its locks; `waiter` must block on them,
 * then both finish. A deadlock or lock timeout fails one of them. `whileWaiting` observes
 * the blocked state before the holder is released.
 */
export async function overlap<A, B>(
  h: Harness,
  holder: (hold: () => Promise<void>) => Promise<A>,
  waiter: () => Promise<B>,
  whileWaiting?: () => Promise<void>,
): Promise<[A, B]> {
  const entered = signal();
  const release = signal();
  const first = holder(async () => {
    entered.fire();
    await release.fired;
  });
  let second: Promise<B> | undefined;
  try {
    await bounded(entered.fired);
    second = waiter();
    second.catch(() => undefined);
    await someoneWaits(h);
    await whileWaiting?.();
  } finally {
    release.fire();
  }
  return bounded(Promise.all([first, second!]));
}

/** A finance transaction that keeps its locks until `hold` resolves. */
export const holding =
  (hold: () => Promise<void>): typeof financeTransaction =>
  (db, body) =>
    financeTransaction(db, async (tx, fin) => {
      try {
        return await body(tx, fin);
      } finally {
        await hold();
      }
    });
