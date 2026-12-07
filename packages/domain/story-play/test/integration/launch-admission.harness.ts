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
} from '@offscreen/db';
import type { Actor } from '@offscreen/document-collections';
import { financeTransaction } from '@offscreen/usage/composition';
import {
  launchStory,
  type LaunchDeps,
  type LaunchResult,
} from '../../src/admission/launch.js';
import {
  quoteLaunch,
  type EffectiveSelection,
  type LaunchSelection,
} from '../../src/admission/quote.js';
import type { QuoteKeyRing } from '../../src/execution/quote-token.js';
import {
  writerAdmissionPolicy,
  type WriterRouteConfiguration,
} from '../../src/execution/writer-policy.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { newProfile, type Pin } from '../fixtures/rows.js';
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
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
};
export const POLICY = writerAdmissionPolicy(ROUTE);

export const KEY_1 = { kid: 'k1', key: Buffer.alloc(32, 1) };
export const KEY_2 = { kid: 'k2', key: Buffer.alloc(32, 2) };
export const KEYS: QuoteKeyRing = { current: KEY_1, previous: [] };

const urlFor = (base: string, user: string, password: string, db?: string) => {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  if (db !== undefined) url.pathname = `/${db}`;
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
  for (const row of mirrored.rows) await admin.query(row.grant);
}

async function usageGrants(admin: Client): Promise<void> {
  for (const text of [
    `grant update (created_at) on usage_account to ${ROLE}`,
    `grant select on ${USAGE_TABLES.join(', ')} to ${ROLE}`,
    `grant insert on usage_operation, usage_attempt, usage_observation to ${ROLE}`,
    `grant update (closed_to_new_at, close_reason, close_digest, run_binding_version, run_namespace, run_workflow_id, run_id, run_bound_at) on usage_operation to ${ROLE}`,
    `grant update (state, effect_issuer, billing_namespace, provider_effect_id, actual_usd, final_observation_id, release_observation_id, finalized_at, permit_expires_at, dispatch_committed_at) on usage_attempt to ${ROLE}`,
  ])
    await admin.query(text);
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
    if (!created) return;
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
      policy: POLICY,
      keys: KEYS,
      release,
      funding: async () => ({
        fundingMode: 'sponsored',
        // Usage requires authority to outlive the operation: the 24 h attempt deadline.
        validUntil: new Date(Date.now() + 48 * 60 * 60_000).toISOString(),
      }),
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
          policy: POLICY,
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
          if (row!.past) return;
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
