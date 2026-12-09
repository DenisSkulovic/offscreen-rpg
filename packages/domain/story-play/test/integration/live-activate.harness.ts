// LIVE-ACTIVATE-01: live lane, zero-allowance payer, spending permission helpers.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Client } from 'pg';
import type { Actor } from '@offscreen/document-collections';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
  type Db,
} from '@offscreen/db';
import { financeTransaction } from '@offscreen/usage/composition';
import type { LaunchDeps, LaunchResult } from '../../src/commands/launch.js';
import { launchStory } from '../../src/commands/launch.js';
import {
  quoteLaunch,
  type LaunchSelection,
} from '../../src/commands/quotes.js';
import { storyPlayRuntime } from '../../src/execution/index.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
  type WriterRouteConfiguration,
} from '../../src/writing/route-policy.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { newProfile } from '../fixtures/rows.js';
import { bell } from '../fixtures/starter.js';
import {
  FURTHER_TABLES,
  KEYS,
  type Player,
  type Quoted,
} from './launch-admission.harness.js';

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
const USAGE_TABLES = [
  'usage_account',
  'usage_admin_action',
  'usage_attempt',
  'usage_lane',
  'usage_observation',
  'usage_operation',
  'usage_policy_revision',
];

const REPO_ROOT = join(__dirname, '../../../../../..');
const ROLE = 'usage_composition_runtime';
const OPERATOR = 'operator-1';

export const LIVE_ROUTE: WriterRouteConfiguration = {
  transport: 'live',
  routeId: 'live-qual',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'live-issuer',
  billingNamespace: 'live-qual',
  endpoint: LIVE_OPENROUTER_CHAT_ENDPOINT,
  priceVersion: 'qual-1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxOutputTokensPerStep: 8192,
  maxPhysicalDispatches: 4,
  capMicrousd: {
    initialization: '500000',
    opening: '500000',
    continuation: '500000',
  },
};
export const LIVE_POLICY = writerAdmissionPolicy(LIVE_ROUTE);

const LIVE_DEV_RUNTIME = storyPlayRuntime({
  deployment: 'development-poc',
  scriptedRuntimeConfigured: false,
});

const { executeAdminCommand } = createRequire(__filename)(
  join(REPO_ROOT, 'packages/commerce/usage/dist/src/admin.js'),
) as {
  executeAdminCommand: (
    db: Db,
    authority: { authorize(): Promise<{ ok: true }> },
    command: Record<string, unknown>,
  ) => Promise<{ status: string }>;
};

// Usage exports no schema subpath; the built module gives the historical admission digest.
const { admissionSchema, admissionDigest } = createRequire(__filename)(
  join(REPO_ROOT, 'packages/commerce/usage/dist/src/schemas.js'),
) as {
  admissionSchema: { parse(value: unknown): unknown };
  admissionDigest(admission: unknown): string;
};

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

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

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

export interface LiveActivateHarness {
  readonly fx: StoryPlayFixture;
  readonly db: Database['db'];
  readonly laneId: string;
  readonly release: Awaited<ReturnType<typeof bell>>['release'];
  readonly errors: string[];
  rows<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  counts(): Promise<Record<string, number>>;
  player(allowanceMicrousd?: string): Promise<Player>;
  quote(player: Player, selection?: Partial<LaunchSelection>): Promise<Quoted>;
  launch(
    player: Player,
    quoted: Quoted,
    over?: Partial<LaunchDeps>,
    request?: Record<string, unknown>,
  ): Promise<LaunchResult>;
  liveDeps(over?: Partial<LaunchDeps>): LaunchDeps;
  /** Command dependencies, so the shared command helpers run against the live lane. */
  deps: LiveActivateHarness['liveDeps'];
  /** Replaces the sponsored lifetime allowance published by `player`. */
  allowance(player: Player, limitMicrousd: string): Promise<void>;
  /**
   * Rewrites the attempt's Usage operation as one admitted under a retired mission permission
   * (association columns and admission digest), the way historical rows look.
   */
  markMissionBound(attemptId: string): Promise<string>;
  close(): Promise<void>;
  readonly operatorDb: Database['db'];
  readonly operatorId: string;
}

export async function createLiveActivateHarness(): Promise<LiveActivateHarness> {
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
    const { release } = await bell();
    const priceDigest = LIVE_POLICY.initialization.priceDigest;
    const laneId = randomUUID();

    const run = async (command: Record<string, unknown>) => {
      const result = await executeAdminCommand(
        migrator.db,
        { authorize: async () => ({ ok: true }) },
        {
          operatorId: OPERATOR,
          reason: 'live-activate-qualification',
          evidenceDigest: sha(randomUUID()),
          ...command,
        },
      );
      assert.equal(result.status, 'applied', JSON.stringify(result));
    };

    await run({
      kind: 'create_lane',
      commandId: laneId,
      issuer: LIVE_ROUTE.issuer,
      billingNamespace: LIVE_ROUTE.billingNamespace,
      transport: 'live',
    });
    await run({
      kind: 'configure_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '1',
      routeApprovals: [
        {
          routeId: LIVE_ROUTE.routeId,
          routeVersion: LIVE_ROUTE.routeVersion,
          providerId: LIVE_ROUTE.providerId,
          modelId: LIVE_ROUTE.modelId,
          priceDigest,
        },
      ],
      disable: false,
    });
    const lifetime = (key: string, limitMicrousd: string) => ({
      key,
      limitMicrousd,
      window: { kind: 'lifetime' },
    });
    const publish = (scopeKind: string, scopeKey: string, rules: unknown[]) =>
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

    const player = async (allowance = '0'): Promise<Player> => {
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
          transport: 'live',
        });
        resumed = true;
      }
      return {
        actor: { userId } as Actor,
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

    const quote = async (
      who: Player,
      selection: Partial<LaunchSelection> = {},
    ): Promise<Quoted> => {
      const result = await quoteLaunch(
        db,
        {
          authority: { live: LIVE_POLICY },
          storyRuntime: LIVE_DEV_RUNTIME,
          keys: KEYS,
          release,
          ttlSeconds: 600,
        },
        who.actor,
        {
          kind: 'custom',
          premise: 'A bell under the tide.',
          profilePin: who.pin,
          ...selection,
        } as LaunchSelection,
      );
      assert.equal(result.status, 'quoted', JSON.stringify(result));
      return {
        launchId: result.launchId,
        selection: result.effectiveSelection,
        quoteToken: result.quoteToken,
        expiresAt: result.expiresAt,
      };
    };

    const liveDeps = (over: Partial<LaunchDeps> = {}): LaunchDeps => ({
      authority: { live: LIVE_POLICY },
      storyRuntime: LIVE_DEV_RUNTIME,
      keys: KEYS,
      release,
      financeTransaction: diagnosed,
      ...over,
    });

    const rows = async <T>(text: string, params: unknown[] = []) =>
      (await reader.query(text, params)).rows as T[];

    return {
      fx,
      db,
      operatorDb: migrator.db,
      operatorId: OPERATOR,
      laneId,
      release,
      errors,
      rows,
      async counts() {
        const tables = [
          'story',
          'story_play_command',
          'usage_operation',
          'usage_attempt',
        ];
        const [row] = await rows<Record<string, number>>(
          `select ${tables.map((t) => `(select count(*)::int from ${t}) as ${t}`).join(', ')}`,
        );
        return row!;
      },
      player,
      quote,
      launch(who, q, over = {}, request = {}) {
        return launchStory(db, liveDeps(over), who.actor, {
          launchId: q.launchId,
          selection: q.selection,
          quoteToken: q.quoteToken,
          ...request,
        });
      },
      liveDeps,
      deps: liveDeps,
      async allowance(who, limitMicrousd) {
        const [current] = await rows<{ revision: string }>(
          `select max(revision)::text as revision from usage_policy_revision
            where lane_id = $1 and scope_kind = 'account' and scope_key = $2`,
          [laneId, who.accountId],
        );
        await run({
          kind: 'publish_policy',
          commandId: randomUUID(),
          laneId,
          scopeKind: 'account',
          scopeKey: who.accountId,
          expectedRevision: current!.revision,
          rules: [lifetime('sponsored-lifetime', limitMicrousd)],
        });
      },
      async markMissionBound(attemptId) {
        const [op] = await rows<Record<string, any>>(
          `select o.* from usage_operation o
             join story_play_attempt a on a.usage_operation_id = o.id where a.id = $1`,
          [attemptId],
        );
        const mission = {
          livePermissionId: randomUUID(),
          livePermissionDigest: sha(randomUUID()),
          liveMissionKey: 'historical-mission',
        };
        const digest = admissionDigest(
          admissionSchema.parse({
            version: 1,
            taskNamespace: op!.task_namespace,
            taskId: op!.task_id,
            accountId: op!.account_id,
            laneId: op!.lane_id,
            actorId: op!.actor_id,
            beneficiaryUserId: op!.beneficiary_user_id,
            purpose: op!.purpose,
            storyId: op!.story_id,
            capability: op!.capability,
            routeId: op!.route_id,
            routeVersion: op!.route_version,
            providerId: op!.provider_id,
            modelId: op!.model_id,
            priceDigest: op!.price_digest,
            scopeRevisions: op!.scope_revisions,
            executionInvocationId: op!.execution_binding.executionInvocationId,
            capMicrousd: String(op!.cap_microusd),
            maxPhysicalDispatches: op!.max_physical_dispatches,
            expiresAt: new Date(op!.expires_at).toISOString(),
            ...mission,
          }),
        );
        await reader.query(
          `update usage_operation set live_permission_id = $2, live_permission_digest = $3,
                  live_mission_key = $4, admission_digest = $5 where id = $1`,
          [
            op!.id,
            mission.livePermissionId,
            mission.livePermissionDigest,
            mission.liveMissionKey,
            digest,
          ],
        );
        return op!.id as string;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
