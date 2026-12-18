// Shared setup of the W6-06 G02 native cases. The code under test runs as the disposable
// composition role; the migrator connection seeds accounts and limits and reads rows back. Requires
// DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Client, type QueryResultRow } from 'pg';
import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
  type Tx,
} from '@offscreen/db';
import type { Actor } from '@offscreen/document-collections';
import {
  authorizeAttempt,
  bindExecution,
  closeOperation,
  financeTransaction,
  reserveAttempt,
  settleAttempt,
  type FinanceLock,
} from '@offscreen/usage/composition';
import { headRow } from '../../fixtures/rows.js';
import { executorRefOf } from '../../../src/legacy/writing/attempts/bind.js';
import { USAGE_SOURCE } from '../../../src/legacy/writing/usage.js';
import {
  admitDecision,
  admitOpeningStart,
  admitRetry,
  type CommandDeps,
} from '../../../src/legacy/commands/run-command.js';
import { readOperationStatus } from '../../../src/legacy/commands/status.js';
import {
  launchStory,
  type LaunchDeps,
  type LaunchResult,
} from '../../../src/legacy/commands/launch.js';
import {
  quoteCommand,
  quoteLaunch,
  type CommandQuoteRequest,
  type EffectiveSelection,
  type LaunchSelection,
} from '../../../src/legacy/commands/quotes.js';
import type { QuoteKeyRing } from '../../../src/legacy/commands/quote-token.js';
import {
  requirePolicyForMode,
  storyPlayRuntime,
} from '../../../src/legacy/execution/story-authority.js';
import type { ExecutionMode } from '../../../src/legacy/schemas/selection.js';
import type {
  WriterAdmissionPolicy,
  WriterRouteConfiguration,
} from '../../../src/legacy/writing/route-policy.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
} from '../../../src/legacy/writing/route-policy.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { bounded, newProfile, type Pin } from '../../fixtures/rows.js';
import { bell } from '../../fixtures/starter.js';

const ROLE = 'usage_composition_runtime';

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

/** Usage's tables, with `game_runtime`'s grants: no delete, and append-only records. */
const USAGE_TABLES = [
  'usage_account',
  'usage_limit',
  'usage_limit_change',
  'usage_total',
  'usage_operation',
  'usage_attempt',
  'usage_settlement',
  'usage_flag',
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

/** A live route whose provider calls the tests script; nothing reaches a provider. */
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

/** What a harness of each mode launches with. */
const DEPLOYMENTS = {
  scripted: {
    authority: SCRIPTED_DEV_AUTHORITY,
    storyRuntime: SCRIPTED_DEV_RUNTIME,
  },
  live: {
    authority: { live: LIVE_POLICY },
    storyRuntime: storyPlayRuntime({
      deployment: 'development-poc',
      scriptedRuntimeConfigured: false,
    }),
  },
} satisfies Record<
  ExecutionMode,
  Pick<LaunchDeps, 'authority' | 'storyRuntime'>
>;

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
  rows<T extends QueryResultRow = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  /** Row counts of every table a launch may write. */
  counts(): Promise<Record<string, number>>;
  deps(over?: Partial<LaunchDeps>): LaunchDeps;
  /** The finance transaction with failure diagnostics; fits launch and command deps. */
  readonly financeTransaction: typeof financeTransaction;
  /** An enabled payer with a lifetime limit in the harness's mode, and an own profile. */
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
  /** Sets the lifetime limit of `player`'s account in the harness's mode. */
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

/** A harness whose launches, commands and limits are in `mode`. */
export async function createHarness(
  mode: ExecutionMode = 'scripted',
): Promise<Harness> {
  const { authority, storyRuntime } = DEPLOYMENTS[mode];
  const fx = await provision();
  const database = new URL(fx.migratorUrl).pathname.slice(1);
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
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
    await createRole(admin, [
      ...STORY_PLAY_TABLES,
      ...FURTHER_TABLES,
      ...USAGE_TABLES,
    ]);
    comp = open(urlFor(fx.migratorUrl, ROLE, password), 8);
    const db = comp.db;
    const { release, pin: experiencePin } = await bell();

    // The platform's limits in the mode; each player gets an account and its lifetime limit.
    const limit = (
      accountId: string | null,
      window: 'lifetime' | 'day',
      amountMicrousd: string,
    ) =>
      reader.query(
        `insert into usage_limit (id, mode, account_id, "window", amount_microusd, version)
         values ($1, $2, $3, $4, $5, 1)`,
        [randomUUID(), mode, accountId, window, amountMicrousd],
      );
    await limit(null, 'lifetime', '1000000000');
    await limit(null, 'day', '1000000000');

    const errors: string[] = [];
    const player: Harness['player'] = async (allowance = '1000000') => {
      const userId = `user-${randomUUID()}`;
      const accountId = randomUUID();
      await reader.query(
        'insert into usage_account (id, user_id, enabled) values ($1, $2, true)',
        [accountId, userId],
      );
      await limit(accountId, 'lifetime', allowance);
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
          const message =
            error instanceof Error ? error.message : String(error);
          const cause =
            error instanceof Error && error.cause instanceof Error
              ? error.cause.message
              : '';
          errors.push(`${message} ${cause}`);
          throw error;
        }
      });

    const deps: Harness['deps'] = (over = {}) => ({
      authority,
      storyRuntime,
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
          authority,
          storyRuntime,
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

    const rows: Harness['rows'] = async <T extends QueryResultRow>(
      text: string,
      params: unknown[] = [],
    ) => (await reader.query<T>(text, params)).rows;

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
        return headRow(
          await rows<Record<string, number>>(
            `select ${tables.map((t) => `(select count(*)::int from ${t}) as ${t}`).join(', ')}`,
          ),
          'table counts',
        );
      },
      deps,
      financeTransaction: diagnosed,
      player,
      async allowance(who, limitMicrousd) {
        await reader.query(
          `update usage_limit set amount_microusd = $2, version = version + 1
            where account_id = $1 and mode = $3 and "window" = 'lifetime'`,
          [who.accountId, limitMicrousd, mode],
        );
      },
      quote: (who, selection = {}, over) =>
        quoted(
          who,
          {
            kind: 'custom',
            premise: 'A bell under the tide.',
            profilePin: who.pin,
            executionMode: mode,
            ...selection,
          },
          over,
        ),
      quotePrepared: (who, over) =>
        quoted(
          who,
          {
            kind: 'prepared',
            experiencePin,
            executionMode: mode,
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
          const row = headRow(
            await rows<{ past: boolean }>(
              'select clock_timestamp() > $1::timestamptz as past',
              [expiresAt],
            ),
            'clock past quote expiry',
          );
          if (row.past) {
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
    { holdPermitted: () => Promise.resolve(true) },
    { openingPolicy },
  );
  assert.ok(
    result.status === 'admitted',
    `${JSON.stringify(result)} ${h.errors.join()}`,
  );
  const row = headRow(
    await h.rows<{ admissionId: string; attemptId: string }>(
      `select admission_id as "admissionId", attempt_id as "attemptId"
       from story_play_command where actor_user_id = $1 and command_key = $2`,
      [who.actor.userId, q.launchId],
    ),
    'launch command receipt',
  );
  return {
    player: who,
    launchId: q.launchId,
    storyId: result.storyId,
    ...row,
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
): CommandDeps => {
  const { authority, hints } = h.deps();
  return {
    authority,
    keys: KEYS,
    hints,
    financeTransaction: h.financeTransaction,
    ...over,
  };
};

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

export interface OperationRow extends Record<string, unknown> {
  id: string;
  task_key: string;
  mode: string;
  /** The bound execution, once an executor is bound. */
  execution: string | null;
}

/** The Usage operation of one attempt. */
export async function operationOf(
  h: Harness,
  attemptId: string,
): Promise<OperationRow> {
  const [row] = await h.rows<OperationRow>(
    `select o.id, o.task_key, o.mode, o.execution
       from usage_operation o join story_play_attempt a on a.usage_operation_id = o.id
      where a.id = $1`,
    [attemptId],
  );
  assert.ok(row);
  return row;
}

/** Closes the attempt's operation as failed, which a cleared retry needs. */
export async function closeAttemptOperation(
  h: Harness,
  attemptId: string,
): Promise<void> {
  const op = await operationOf(h, attemptId);
  const result = await committed(h, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: op.id,
      execution: op.execution,
      outcome: 'failed',
    }),
  );
  assert.equal(result.status, 'closed', JSON.stringify(result));
}

const RUN = { namespace: 'test', workflowId: 'wf', runId: 'run-1' };

/** One provider call of the attempt's operation, authorized and not yet settled. */
export async function dispatched(
  h: Harness,
  attemptId: string,
  { route = ROUTE } = {},
) {
  const op = await operationOf(h, attemptId);
  const execution = executorRefOf(RUN);
  const physical = await committed(h, async (tx, fin) => {
    const bound = await bindExecution(tx, fin, {
      operationId: op.id,
      execution,
    });
    assert.equal(bound.status, 'bound', JSON.stringify(bound));
    const reserved = await reserveAttempt(tx, fin, {
      operationId: op.id,
      execution,
      attemptKey: `phys-${attemptId}`,
      source: USAGE_SOURCE,
      provider: route.providerId,
      item: route.modelId,
      amountMicrousd: 2n,
    });
    assert.ok(reserved.status === 'reserved', JSON.stringify(reserved));
    const authorized = await authorizeAttempt(tx, fin, {
      attemptId: reserved.attemptId,
      execution,
    });
    assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
    return reserved.attemptId;
  });

  /** A `null` amount reports an unknown outcome; otherwise the charge in USD. */
  const observe = async (
    tx: Tx,
    fin: FinanceLock,
    amount: string | null,
  ): Promise<void> => {
    const result = await settleAttempt(tx, fin, {
      attemptId: physical,
      outcome:
        amount === null
          ? { kind: 'unknown', effectId: null }
          : {
              kind: 'charged',
              costUsd: amount,
              effectId: `effect-${attemptId}`,
            },
    });
    assert.notEqual(result.status, 'denied', JSON.stringify(result));
  };
  return { observe };
}

/* ---------- Lock overlap ---------- */

const signal = (): { fire: () => void; fired: Promise<void> } => {
  let fire: () => void = () => assert.fail('signal not initialized');
  const fired = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { fire, fired };
};

/** Resolves once a backend of this database waits for a lock. */
async function someoneWaits(h: Harness): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const row = headRow(
      await h.rows<{ n: number }>(
        `select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`,
      ),
      'blocked lock waiters',
    );
    if (row.n > 0) {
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
  return bounded(Promise.all([first, second]));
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
