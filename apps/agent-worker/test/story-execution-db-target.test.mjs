// Offline proof for the D06 E1 guarded disposable database setup (14 T02). The pg client is an in-memory catalog
// model that records every issued statement; migration is an injected fake; nothing connects to a database,
// Kubernetes, Temporal or the network.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as T from './story-execution-fixture/target.mjs';
import * as D from './story-execution-fixture/database.mjs';
import { FIXTURE_RELATIONS } from './story-execution-fixture/schema.mjs';

const RUN = '22222222-2222-4222-8222-222222222222';
const SHA = 'b'.repeat(40);
const UID = process.getuid();
const MIG = { name: 'mig_role', oid: 16402 };
const RUNR = { name: 'run_role', oid: 16403 };
const D06 = [
  'story_execution',
  'story_execution_invocation',
  'story_execution_delivery',
];
const FIXTURE_SQL = '-- fixture ddl marker\nCREATE TABLE fixture_owner ();';

function catalog(over = {}) {
  const c = {
    identity: {
      database: 'offscreen_db_test',
      user: MIG.name,
      database_oid: 16401,
      role_oid: MIG.oid,
      system_identifier: '7123456789012345678',
      server_version: 180007,
      host: '127.0.0.1',
      port: 55432,
      encoding: 'UTF8',
      database_owner_oid: MIG.oid,
    },
    runtimeFlags: {
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolbypassrls: false,
      rolreplication: false,
    },
    runtimeMemberships: 0,
    reverseMember: false,
    runtimeOwned: 0,
    relations: [], // [{schema,name,owner}]
    extraSchemas: 0,
    otherSchemaCount: 0, // projected as count(*)::int by the real query
    omitSchemaCount: false,
    borrowers: 0,
    publicTemp: false,
    publicSchemaCreate: false,
    inherited: new Set(), // `${table}:${PRIV}` held through membership/PUBLIC
    grantOption: new Set(),
    grants: new Set(),
    connect: false,
    usage: false,
    statements: [],
    migrations: 0,
    ...over,
  };
  const priv = (table, p) =>
    c.grants.has(`${table}:${p}`) || c.inherited.has(`${table}:${p}`);
  c.client = {
    ended: false,
    async end() {
      c.client.ended = true;
    },
    async query(text) {
      c.statements.push(text);
      const rows = (r) => ({ rows: r });
      if (text.startsWith('SELECT current_database() AS database'))
        return rows([c.identity]);
      if (text.includes('FROM pg_roles WHERE rolname = ANY'))
        return rows([
          {
            name: MIG.name,
            oid: MIG.oid,
            rolsuper: false,
            rolcreaterole: false,
            rolcreatedb: false,
            rolbypassrls: false,
            rolreplication: false,
          },
          { name: RUNR.name, oid: c.runtimeOid ?? RUNR.oid, ...c.runtimeFlags },
        ]);
      if (text.includes('FROM pg_auth_members'))
        return rows([{ n: c.runtimeMemberships }]);
      if (text.startsWith('SELECT pg_has_role'))
        return rows([{ member: c.reverseMember }]);
      if (text.includes('relowner = $1')) return rows([{ n: c.runtimeOwned }]);
      if (text.includes('AS extra_schemas'))
        return rows([
          { relations: c.relations.length, extra_schemas: c.extraSchemas },
        ]);
      if (text.includes('FROM pg_stat_activity'))
        return rows([{ n: c.borrowers }]);
      if (text.includes('AS db_temp'))
        return rows([
          {
            connect: c.connect || c.publicConnect === true,
            db_create: false,
            db_temp: c.publicTemp,
            public_usage: c.usage,
            public_create: c.publicSchemaCreate,
            ...(c.omitSchemaCount
              ? {}
              : { other_schema_count: c.otherSchemaCount }),
          },
        ]);
      if (text.includes('AS grant_option'))
        return rows(
          c.relations.map((r) => ({
            schema: r.schema,
            name: r.name,
            owner_oid: r.owner,
            select: priv(r.name, 'SELECT'),
            insert: priv(r.name, 'INSERT'),
            update: priv(r.name, 'UPDATE'),
            delete: priv(r.name, 'DELETE'),
            truncate: priv(r.name, 'TRUNCATE'),
            references: priv(r.name, 'REFERENCES'),
            trigger: priv(r.name, 'TRIGGER'),
            maintain: priv(r.name, 'MAINTAIN'),
            grant_option: c.grantOption.has(r.name),
          })),
        );
      if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK')
        return rows([]);
      if (text === FIXTURE_SQL) {
        if (c.failFixture) throw new Error('boom');
        for (const n of FIXTURE_RELATIONS)
          c.relations.push({ schema: 'public', name: n, owner: MIG.oid });
        return rows([]);
      }
      let m =
        /^GRANT CONNECT ON DATABASE "offscreen_db_test" TO "run_role"$/.exec(
          text,
        );
      if (m) {
        c.connect = true;
        return rows([]);
      }
      if (text === 'GRANT USAGE ON SCHEMA public TO "run_role"') {
        c.usage = true;
        return rows([]);
      }
      m = /^GRANT ([A-Z, ]+) ON TABLE public\."([a-z_]+)" TO "run_role"$/.exec(
        text,
      );
      if (m) {
        for (const p of m[1].split(', ')) c.grants.add(`${m[2]}:${p}`);
        return rows([]);
      }
      throw new Error(`unexpected sql: ${text}`);
    },
  };
  return c;
}

function world(cat, over = {}) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-db-')),
  );
  const home = path.join(root, 'home');
  const checkout = path.join(root, 'checkout');
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(checkout);
  const pg = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: MIG.name,
    migrationRoleOid: MIG.oid,
    runtimeRole: RUNR.name,
    runtimeRoleOid: RUNR.oid,
    migrationUrlFile: path.join(root, 'mig.url'),
    runtimeUrlFile: path.join(root, 'run.url'),
  };
  fs.writeFileSync(
    pg.migrationUrlFile,
    `postgresql://mig_role:migpw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  fs.writeFileSync(
    pg.runtimeUrlFile,
    `postgresql://run_role:runpw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  const manifest = {
    schema: 'story-execution-qualification.v1',
    sourceSha: SHA,
    runId: RUN,
    suite: 'sql-a',
    postgres: pg,
    temporal: null,
    authorization: {
      exclusiveDb: true,
      installSchemaAndGrants: true,
      nativeNamespaceAndOwnedRuns: false,
    },
    leasePath: path.join(
      home,
      '.offscreen',
      'qualification',
      'db-claims',
      `${pg.systemIdentifier}-${pg.databaseOid}`,
    ),
    journalPath: path.join(
      checkout,
      '.offscreen',
      'qualification',
      RUN,
      'journal.jsonl',
    ),
  };
  const proc = {
    readFile: (p) => {
      if (p !== '/proc/self/stat') throw new Error('ENOENT');
      return Buffer.from(
        `111 (node) S ${['1', '1', '1', '0', '-1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'].join(' ')} 555 0`,
      );
    },
    uid: () => UID,
    pid: () => 7777,
  };
  const w = {
    root,
    home,
    checkout,
    manifest,
    pg,
    proc,
    cat,
    clients: [],
    migrations: [],
    ...over,
  };
  w.admit = (extra = {}) =>
    T.admitTarget({
      manifestObject: w.manifest,
      suite: 'sql-a',
      native: false,
      authorizeDisposable: true,
      ...extra,
      deps: {
        fs,
        proc,
        home,
        checkout,
        readDbIdentity: async () => ({
          systemIdentifier: pg.systemIdentifier,
          serverVersion: 180007,
          host: pg.host,
          port: pg.port,
          database: pg.database,
          databaseOid: pg.databaseOid,
          migrationRoleOid: pg.migrationRoleOid,
          runtimeRoleOid: pg.runtimeRoleOid,
          otherSessions: 0,
        }),
      },
    });
  w.deps = {
    fs,
    migrationsFolder: '/fake/migrations',
    readFixtureSql: () => FIXTURE_SQL,
    makeClient: async (role) => {
      w.clients.push(role);
      return cat.client;
    },
    applyMigrations: async (config, folder) => {
      w.migrations.push({ config, folder });
      for (const n of [...D06, 'outbox'])
        cat.relations.push({ schema: 'public', name: n, owner: MIG.oid });
      cat.relations.push({
        schema: 'drizzle',
        name: '__drizzle_migrations',
        owner: MIG.oid,
      });
      cat.migrations += 1;
    },
  };
  return w;
}

const mutating = (cat) =>
  cat.statements.filter((s) => /^(GRANT|BEGIN|CREATE|-- fixture)/.test(s));

async function refuses(cat, code, mutate) {
  const w = world(cat);
  const a = await w.admit();
  await assert.rejects(
    D.installDatabase({ admission: a, deps: w.deps }),
    (e) => e instanceof T.TargetRefusal && e.code === code,
    `expected ${code}`,
  );
  assert.equal(w.migrations.length, 0, 'no migration');
  assert.deepEqual(mutating(cat), [], 'no DDL or grant');
  assert.equal(cat.client.ended, true, 'migration session closed');
  assert.deepEqual(w.clients, ['migration'], 'runtime role never connected');
  void mutate;
}

test('positive: preflight, migration, fixture DDL, exact grants, effective proof, journaled', async () => {
  const cat = catalog();
  const w = world(cat);
  const a = await w.admit();
  const r = await D.installDatabase({ admission: a, deps: w.deps });
  assert.deepEqual(w.clients, ['migration']);
  assert.equal(w.migrations.length, 1);
  assert.equal(w.migrations[0].folder, '/fake/migrations');
  assert.equal(w.migrations[0].config.max, 1);
  assert.match(
    w.migrations[0].config.connectionString,
    /^postgresql:\/\/mig_role:/,
  );
  const grants = cat.statements.filter((s) => s.startsWith('GRANT'));
  assert.deepEqual(grants, D.buildGrantStatements('run_role'));
  assert.equal(grants.length, 2 + 10);
  for (const g of grants)
    assert.doesNotMatch(
      g,
      /DELETE|TRUNCATE|REFERENCES|TRIGGER|GRANT OPTION|CREATE|ALL|PUBLIC/,
    );
  // order: migration happened before fixture DDL before grants
  const iFix = cat.statements.indexOf(FIXTURE_SQL);
  const iGrant = cat.statements.findIndex((s) => s.startsWith('GRANT'));
  assert.ok(iFix > -1 && iGrant > iFix);
  assert.deepEqual(
    [...cat.grants].filter((g) => g.endsWith(':DELETE')),
    [],
  );
  const kinds = fs
    .readFileSync(a.manifest.journalPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l).kind);
  assert.deepEqual(kinds, [
    'intent.admission',
    'outcome.admission',
    'intent.db-preflight',
    'outcome.db-preflight',
    'intent.db-migrate',
    'outcome.db-migrate',
    'intent.db-fixture-ddl',
    'outcome.db-fixture-ddl',
    'intent.db-grants',
    'outcome.db-grants',
    'intent.db-verify',
    'outcome.db-verify',
  ]);
  const journalText = fs.readFileSync(a.manifest.journalPath, 'utf8');
  assert.doesNotMatch(journalText, /migpw|runpw|postgresql:/);
  const cfg = r.runtimeConfig();
  assert.equal(cfg.max, 4);
  assert.equal(cfg.managed.queueLimit, 8);
  assert.match(cfg.connectionString, /run_role:runpw/);
});

test('negative: missing disposable authorization refuses before any database session', async () => {
  const cat = catalog();
  const w = world(cat);
  const a = await w.admit();
  const weak = {
    ...a,
    manifest: {
      ...a.manifest,
      authorization: {
        ...a.manifest.authorization,
        installSchemaAndGrants: false,
      },
    },
  };
  await assert.rejects(
    D.installDatabase({ admission: weak, deps: w.deps }),
    (e) => e.code === 'missing-db-authorization',
  );
  assert.deepEqual(w.clients, []);
  assert.deepEqual(cat.statements, []);
});

test('negative: wrong session identity, role, owner, encoding or version => no migration/DDL/grant', async () => {
  for (const [code, patch] of [
    ['db-session-identity-mismatch', { user: 'other' }],
    ['db-session-identity-mismatch', { database: 'postgres' }],
    ['db-session-identity-mismatch', { database_oid: 1 }],
    ['db-session-identity-mismatch', { encoding: 'SQL_ASCII' }],
    ['db-session-identity-mismatch', { server_version: 170000 }],
    ['db-session-identity-mismatch', { system_identifier: '1' }],
    ['db-session-identity-mismatch', { host: '10.0.0.5' }],
    ['db-owner-not-migration-role', { database_owner_oid: 10 }],
  ]) {
    const cat = catalog();
    Object.assign(cat.identity, patch);
    await refuses(cat, code);
  }
});

test('negative: runtime role identity, privileged flags, membership or ownership refuse', async () => {
  await refuses(catalog({ runtimeOid: 99 }), 'db-role-identity-mismatch');
  for (const f of [
    'rolsuper',
    'rolcreaterole',
    'rolcreatedb',
    'rolbypassrls',
    'rolreplication',
  ]) {
    const cat = catalog();
    cat.runtimeFlags[f] = true;
    await refuses(cat, 'db-runtime-role-privileged');
  }
  await refuses(
    catalog({ runtimeMemberships: 1 }),
    'db-runtime-role-membership',
  );
  await refuses(catalog({ reverseMember: true }), 'db-runtime-role-membership');
  await refuses(catalog({ runtimeOwned: 1 }), 'db-runtime-role-owns-objects');
});

test('negative: non-fresh or partially set up database, or other borrower, refuses', async () => {
  await refuses(
    catalog({
      relations: [
        { schema: 'public', name: 'story_execution', owner: MIG.oid },
      ],
    }),
    'db-not-fresh',
  );
  await refuses(catalog({ extraSchemas: 1 }), 'db-not-fresh');
  await refuses(catalog({ borrowers: 1 }), 'db-other-borrowers');
});

test('negative: inherited or PUBLIC privilege on the runtime role is refused, never repaired', async () => {
  await refuses(catalog({ publicTemp: true }), 'db-runtime-excess-privilege');
  await refuses(
    catalog({ publicSchemaCreate: true }),
    'db-runtime-excess-privilege',
  );
  await refuses(
    catalog({ publicConnect: true }),
    'db-runtime-preexisting-grant',
  );
});

test('negative: post-grant excess inherited privilege fails verification and leaves target intact', async () => {
  for (const [priv, table] of [
    ['DELETE', 'story_execution'],
    ['TRUNCATE', 'fixture_scene'],
    ['SELECT', 'drizzle_unrelated'],
  ]) {
    const cat = catalog();
    cat.inherited.add(`${table}:${priv}`);
    cat.inheritedLate = true;
    const w = world(cat);
    const a = await w.admit();
    // inherited privilege appears only on relations that exist after migration
    cat.inherited.add(`${table}:${priv}`);
    const origApply = w.deps.applyMigrations;
    w.deps.applyMigrations = async (...args) => {
      await origApply(...args);
      cat.relations.push({
        schema: 'public',
        name: 'drizzle_unrelated',
        owner: MIG.oid,
      });
    };
    // pre-migration there are no relations so preflight passes; the inherited privilege is caught after grants
    await assert.rejects(
      D.installDatabase({ admission: a, deps: w.deps }),
      (e) =>
        e instanceof T.TargetRefusal &&
        e.code === 'db-runtime-excess-privilege',
    );
    assert.equal(cat.client.ended, true);
    assert.ok(
      !cat.statements.some((s) => /^(REVOKE|DROP|CREATE ROLE|ALTER)/.test(s)),
      'no repair',
    );
    const lines = fs
      .readFileSync(a.manifest.journalPath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const last = lines.at(-1);
    assert.equal(last.kind, 'outcome.db-verify');
    assert.equal(last.fields.ok, false);
  }
});

test('negative: grant-option or wrong relation owner is refused', async () => {
  const cat = catalog();
  cat.grantOption.add('outbox');
  const w = world(cat);
  const a = await w.admit();
  await assert.rejects(
    D.installDatabase({ admission: a, deps: w.deps }),
    (e) => e.code === 'db-runtime-excess-privilege',
  );
  const cat2 = catalog();
  const w2 = world(cat2);
  const a2 = await w2.admit();
  const orig = w2.deps.applyMigrations;
  w2.deps.applyMigrations = async (...args) => {
    await orig(...args);
    cat2.relations.find((r) => r.name === 'outbox').owner = RUNR.oid;
  };
  await assert.rejects(
    D.installDatabase({ admission: a2, deps: w2.deps }),
    (e) => e.code === 'db-relation-owner',
  );
});

test('negative: changed lease record stops before migration; fixture DDL failure rolls back and skips grants', async () => {
  const cat = catalog();
  const w = world(cat);
  const a = await w.admit();
  fs.writeFileSync(
    path.join(a.manifest.leasePath, 'owner.json'),
    '{"tampered":true}\n',
    { mode: 0o600 },
  );
  await assert.rejects(
    D.installDatabase({ admission: a, deps: w.deps }),
    (e) => e.code === 'lease-record-changed',
  );
  assert.deepEqual(w.clients, []);

  const cat2 = catalog({ failFixture: true });
  const w2 = world(cat2);
  const a2 = await w2.admit();
  await assert.rejects(
    D.installDatabase({ admission: a2, deps: w2.deps }),
    /boom/,
  );
  assert.ok(cat2.statements.includes('ROLLBACK'));
  assert.ok(!cat2.statements.some((s) => s.startsWith('GRANT')));
});

test('grant statements: validated identifiers only, fixed relation set', () => {
  assert.throws(
    () => D.buildGrantStatements('x"; DROP TABLE y; --'),
    (e) => e.code === 'db-identifier-invalid',
  );
  assert.deepEqual(D.RUNTIME_RELATIONS.length, 10);
  assert.equal(D.RUNTIME_POOL_MAX, 4);
  assert.equal(D.RUNTIME_QUEUE_LIMIT, 8);
});

test('runtime schema predicate: system catalog USAGE is not an excess privilege; any CREATE or application-schema USAGE still is', async () => {
  const cat = catalog();
  const pgIdentity = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: MIG.name,
    migrationRoleOid: MIG.oid,
    runtimeRole: RUNR.name,
    runtimeRoleOid: RUNR.oid,
  };
  await D.preflightDatabase(cat.client, pgIdentity);
  const text = cat.statements.find((s) => s.includes('AS other_schema_count'));
  assert.ok(text, 'schema privilege query issued');
  const where = text.slice(text.indexOf('FROM pg_namespace'));
  // CREATE is refused on every non-public schema, system ones included
  assert.match(where, /has_schema_privilege\(\$1::oid, oid, 'CREATE'\)/);
  // USAGE is refused only outside the system schemas (PUBLIC holds USAGE on pg_catalog / information_schema)
  assert.match(
    where,
    /nspname NOT IN \('pg_catalog','information_schema','pg_toast'\) AND has_schema_privilege\(\$1::oid, oid, 'USAGE'\)/,
  );
  assert.doesNotMatch(where, /'USAGE,CREATE'/);
  // a catalog reporting any schema is still refused by the predicate consumer
  cat.otherSchemaCount = 1;
  await assert.rejects(
    () => D.preflightDatabase(cat.client, pgIdentity),
    /db-runtime-excess-privilege/,
  );
});

const MALFORMED_COUNTS = [
  ['former name[] string', '{}'],
  ['numeric string', '0'],
  ['null', null],
  ['undefined value', undefined],
  ['array', []],
  ['negative', -1],
  ['fraction', 1.5],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['bigint', 0n],
  ['boolean', false],
];

test('D6-PGFIX the schema privilege projection is count(*)::int with the unchanged predicate', async () => {
  const cat = catalog();
  const w = world(cat);
  await D.installDatabase({ admission: await w.admit(), deps: w.deps });
  const text = cat.statements.find((s) => s.includes('AS other_schema_count'));
  assert.ok(text);
  assert.match(text, /\(SELECT count\(\*\)::int FROM pg_namespace/);
  assert.doesNotMatch(text, /array_agg|coalesce|'\{\}'/);
  assert.doesNotMatch(text, /AS other_schemas\b/);
  assert.match(text, /WHERE nspname <> 'public' AND \(/);
  assert.match(text, /has_schema_privilege\(\$1::oid, oid, 'CREATE'\)/);
  assert.match(
    text,
    /nspname NOT IN \('pg_catalog','information_schema','pg_toast'\) AND has_schema_privilege\(\$1::oid, oid, 'USAGE'\)/,
  );
});

test('D6-PGFIX the installed pg 8.23.0 parser yields a number for count(*)::int and a string for the former name[]', async () => {
  const pg = (await import('pg')).default;
  const require = createRequire(import.meta.url);
  assert.equal(require('pg/package.json').version, '8.23.0');
  const INT4 = 23;
  const NAME_ARRAY = 1003;
  assert.strictEqual(pg.types.getTypeParser(INT4, 'text')('0'), 0);
  assert.strictEqual(pg.types.getTypeParser(INT4, 'text')('3'), 3);
  // the failure observed live: an empty name[] reaches JavaScript as the string "{}", whose length is 2
  const former = pg.types.getTypeParser(NAME_ARRAY, 'text')('{}');
  assert.strictEqual(typeof former, 'string');
  assert.strictEqual(former, '{}');
  // the parsed shapes drive the real consumer: the integer passes, the former string can never authorize
  const run = async (value) => {
    const cat = catalog({ otherSchemaCount: value });
    const w = world(cat);
    const a = await w.admit();
    return {
      cat,
      w,
      a,
      result: D.installDatabase({ admission: a, deps: w.deps }),
    };
  };
  const ok = await run(pg.types.getTypeParser(INT4, 'text')('0'));
  await ok.result;
  assert.equal(ok.w.migrations.length, 1);
  const bad = await run(former);
  await assert.rejects(
    bad.result,
    (e) => e instanceof T.TargetRefusal && e.code === 'db-privilege-unreadable',
  );
  assert.equal(bad.w.migrations.length, 0);
  assert.deepEqual(mutating(bad.cat), []);
});

test('D6-PGFIX malformed or missing counts refuse as unreadable and authorize no mutation, before and after grants', async () => {
  for (const [name, value] of MALFORMED_COUNTS) {
    await refuses(
      catalog({ otherSchemaCount: value }),
      'db-privilege-unreadable',
    );
    void name;
  }
  await refuses(catalog({ omitSchemaCount: true }), 'db-privilege-unreadable');
  await refuses(
    catalog({ otherSchemaCount: 2 }),
    'db-runtime-excess-privilege',
  );
  await refuses(
    catalog({ otherSchemaCount: 1 }),
    'db-runtime-excess-privilege',
  );
  // after grants: the verification repeats the same predicate and refuses the same way
  for (const [late, code] of [
    ['{}', 'db-privilege-unreadable'],
    [null, 'db-privilege-unreadable'],
    [1, 'db-runtime-excess-privilege'],
  ]) {
    const cat = catalog();
    const w = world(cat);
    const a = await w.admit();
    const apply = w.deps.applyMigrations;
    w.deps.applyMigrations = async (...args) => {
      await apply(...args);
      cat.otherSchemaCount = late;
    };
    await assert.rejects(
      D.installDatabase({ admission: a, deps: w.deps }),
      (e) => e instanceof T.TargetRefusal && e.code === code,
      String(late),
    );
    const last = fs
      .readFileSync(a.manifest.journalPath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .at(-1);
    assert.equal(last.kind, 'outcome.db-verify');
    assert.equal(last.fields.ok, false);
  }
  // zero passes
  const cat = catalog({ otherSchemaCount: 0 });
  const w = world(cat);
  await D.installDatabase({ admission: await w.admit(), deps: w.deps });
  assert.equal(w.migrations.length, 1);
});

test('D6-PGFIX preflight is journaled: refusal keeps a fixed reason, never driver text', async () => {
  const lines = (a) =>
    fs
      .readFileSync(a.manifest.journalPath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
  // known refusal code
  const cat = catalog({ otherSchemaCount: '{}' });
  const w = world(cat);
  const a = await w.admit();
  await assert.rejects(
    D.installDatabase({ admission: a, deps: w.deps }),
    /db-privilege-unreadable/,
  );
  const j = lines(a);
  assert.deepEqual(j.map((r) => r.kind).slice(-2), [
    'intent.db-preflight',
    'outcome.db-preflight',
  ]);
  assert.deepEqual(j.at(-1).fields, {
    intent: j.at(-2).seq,
    ok: false,
    reason: 'db-privilege-unreadable',
  });
  assert.equal(cat.client.ended, true);
  assert.equal(w.migrations.length, 0);
  assert.deepEqual(mutating(cat), []);
  // unexpected error: generic code, raw message and SQL never serialized
  const cat2 = catalog();
  const orig = cat2.client.query;
  cat2.client.query = async (text, ...rest) => {
    if (text.includes('AS extra_schemas'))
      throw new Error('boom SELECT secret FROM hidden password=hunter2');
    return orig(text, ...rest);
  };
  const w2 = world(cat2);
  const a2 = await w2.admit();
  await assert.rejects(
    D.installDatabase({ admission: a2, deps: w2.deps }),
    /boom/,
  );
  const text = fs.readFileSync(a2.manifest.journalPath, 'utf8');
  assert.match(text, /"reason":"preflight-failed"/);
  assert.doesNotMatch(text, /boom|hunter2|secret|SELECT/);
  assert.equal(cat2.client.ended, true);
  // a refusal code outside the known list is generic too
  assert.ok(D.PREFLIGHT_REFUSAL_CODES.every((c) => /^db-[a-z-]+$/.test(c)));
  // success is journaled as ok
  const w3 = world(catalog());
  const a3 = await w3.admit();
  await D.installDatabase({ admission: a3, deps: w3.deps });
  const k = lines(a3).map((r) => r.kind);
  assert.deepEqual(k.slice(0, 4), [
    'intent.admission',
    'outcome.admission',
    'intent.db-preflight',
    'outcome.db-preflight',
  ]);
});
