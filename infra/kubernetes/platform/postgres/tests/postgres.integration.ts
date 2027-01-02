// Specification tests of the PostgreSQL platform: platform/postgres/REQUIREMENTS.md (PG).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test, vi } from 'vitest';

import {
  DATABASE,
  DATABASE_CLUSTER,
  DEPLOYMENT,
  NETWORK_POLICY,
  RECOVERING_CLUSTER,
  SCHEDULED_BACKUP,
} from '../../../tests/objects.ts';
import {
  ofKind,
  ofRelease,
  podsOf,
  releasesOf,
  render,
  root,
  template,
  WITH_BACKUP,
  WITH_BILLING,
  WITH_WORKER,
} from '../../../tests/render.ts';

// Temporal in the cluster adds its role and databases (PG-4, PG-5).
const WITH_TEMPORAL = { 'services.temporal.mode': 'in-cluster' };
const postgres = (values = {}) => ofRelease(render(values), 'postgres');
function clusterOf(values = {}) {
  const [cluster, ...others] = ofKind(postgres(values), DATABASE_CLUSTER);
  assert.ok(cluster && others.length === 0);
  return cluster.spec;
}

test('PG-1 the operator and one cluster with the instance count from values', () => {
  const values = { 'postgres.instances': '3' };
  const operator = ofRelease(render(values), 'cloudnative-pg');
  assert.equal(ofKind(operator, DEPLOYMENT).length, 1);
  assert.equal(clusterOf(values).instances, 3);
});

test('PG-2 the major version equals the development database', () => {
  const compose = readFileSync(join(root, '../../compose.yaml'), 'utf8');
  const development = /image: postgres:(\d+)\./.exec(compose)?.[1];
  assert.ok(development);
  assert.match(clusterOf().imageName, new RegExp(`:${development}\\.\\d+`));
});

test('PG-4 one unprivileged login role per consumer, passwords from Secrets', () => {
  const { roles } = clusterOf(WITH_TEMPORAL).managed;
  assert.deepEqual(roles.map((role) => role.name).sort(), [
    'game_migrate',
    'game_runtime',
    'temporal',
  ]);
  for (const role of roles) {
    assert.equal(role.login, true, role.name);
    assert.ok(!role.superuser && !role.createrole && !role.createdb, role.name);
    assert.ok(role.passwordSecret.name, role.name);
  }
});

test('PG-5 databases are owned by their consumer roles', () => {
  const owners = ofKind(postgres(WITH_TEMPORAL), DATABASE).map(({ spec }) => [
    spec.name,
    spec.owner,
  ]);
  assert.deepEqual(Object.fromEntries(owners), {
    storyhand: 'game_migrate',
    temporal: 'temporal',
    temporal_visibility: 'temporal',
  });
});

/** The statements on what everyone and the runtime role may do in the application database. */
const runtimeRights = (statements: readonly string[]) =>
  statements
    .map((statement) => statement.replaceAll(/\s+/g, ' ').trim())
    .filter((statement) => /(FROM PUBLIC|TO game_runtime)$/.test(statement))
    .filter((statement) => !/ON DATABASE (postgres|template1) /.test(statement))
    .sort();

/** What the operator grants and revokes on each database, by its name. */
const databasePermissions = () =>
  Object.fromEntries(
    ofKind(postgres(WITH_TEMPORAL), DATABASE).map(({ spec }) => [
      spec.name,
      spec.permissions,
    ]),
  );
const closed = { name: 'public', type: 'revoke' };

test('PG-17 the runtime role gets the rights it has in a development database', () => {
  // A development database gets them at its first start and with the login that looks at it.
  const development = runtimeRights(
    ['postgres-init.sh', 'data-viewer.sql'].flatMap((file) =>
      readFileSync(join(root, '../development', file), 'utf8')
        .replaceAll(/^\s*(--|#).*$/gm, '')
        .split(';'),
    ),
  );
  // On the database itself the operator keeps the rights; the first SQL sets those inside it.
  const onDatabase = [
    'GRANT CONNECT ON DATABASE game TO game_runtime',
    'REVOKE CONNECT, TEMPORARY ON DATABASE game FROM PUBLIC',
  ];
  const { postInitApplicationSQL } = clusterOf().bootstrap.initdb;
  assert.deepEqual(
    [...onDatabase, ...runtimeRights(postInitApplicationSQL)].sort(),
    development,
  );
  assert.deepEqual(databasePermissions().storyhand, {
    connect: [closed, { name: 'game_runtime', type: 'grant' }],
    temporary: [closed],
  });
});

test('PG-16 only its owner, and the runtime role where granted, may connect to a database', () => {
  const { storyhand, ...temporal } = databasePermissions();
  assert.deepEqual(storyhand?.connect?.[0], closed);
  assert.deepEqual(temporal, {
    temporal: { connect: [closed] },
    temporal_visibility: { connect: [closed] },
  });
});

/** The programs of the applications that the policy admits. */
const APPLICATION_USERS = [
  'api',
  'worker',
  'migration',
  'billing-repair',
  'expired-sign-ins',
  'storyteller-publication',
  'reconcile-costs',
  'clear-pictures',
  'erase-accounts',
];
/** Every Pod of a namespace, or those of it that `podSelector` names. */
const namespace = (name: string, podSelector?: object) => ({
  namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': name } },
  ...(podSelector && { podSelector }),
});

test.each([
  { mode: 'disabled', temporal: [] },
  { mode: 'in-cluster', temporal: [namespace('temporal')] },
])(
  'PG-7 the database admits only its consumers and the operator: Temporal $mode',
  ({ mode, temporal }) => {
    const [policy, ...others] = ofKind(
      // The Worker and the story routes need Temporal (KUB-5, WL-40), so both are left out.
      postgres({
        'services.temporal.mode': mode,
        'replicas.worker': '0',
        starterContentDir: '',
      }),
      NETWORK_POLICY,
    );
    assert.ok(policy && others.length === 0);
    const applications = namespace('storyhand', {
      matchExpressions: [
        {
          key: 'app.kubernetes.io/name',
          operator: 'In',
          values: APPLICATION_USERS,
        },
      ],
    });
    const billing = namespace('storyhand', {
      matchLabels: { 'storyhand.io/role-billing': 'true' },
    });
    // The other instances of the cluster, and the release test (PG-11).
    const own = [
      { podSelector: { matchLabels: { 'cnpg.io/cluster': 'postgres' } } },
      {
        podSelector: {
          matchLabels: { 'app.kubernetes.io/name': 'postgres-test' },
        },
      },
    ];
    assert.deepEqual(
      policy.spec.ingress.flatMap((rule) => rule.from ?? [{ everyone: true }]),
      [applications, billing, ...temporal, namespace('cnpg-system'), ...own],
    );
  },
);

test('PG-7 every program of the applications that uses the database is admitted', () => {
  const users = podsOf(render({ ...WITH_WORKER, ...WITH_BILLING }))
    .filter(({ pod }) =>
      pod.containers.some(({ env }) =>
        env.some(({ name }) => name === 'DATABASE_URL'),
      ),
    )
    .map(({ labels }) => labels['app.kubernetes.io/name']);
  assert.deepEqual(users.sort(), [...APPLICATION_USERS].sort());
});

test('PG-8 WAL is archived and base backups are scheduled to object storage', () => {
  assert.ok(
    clusterOf(WITH_BACKUP).plugins.some((plugin) => plugin.isWALArchiver),
  );
  assert.equal(ofKind(postgres(WITH_BACKUP), SCHEDULED_BACKUP).length, 1);
});

test.todo(
  'PG-8 every environment with a database here names a place for backups',
);

/** What the database's release needs, without its namespace. */
const neededByDatabase = (values: Record<string, string>) =>
  releasesOf(values)
    .find(({ name }) => name === 'postgres')
    ?.needs.map((need) => need.split('/').at(-1));

test('PG-8 the database is installed after the plugin that archives it', () => {
  assert.deepEqual(neededByDatabase(WITH_BACKUP), [
    'cloudnative-pg',
    'barman-cloud',
  ]);
  assert.deepEqual(neededByDatabase({}), ['cloudnative-pg']);
});

test('PG-9 the operator removes backups by the retention in the values', () => {
  const objects = postgres({
    ...WITH_BACKUP,
    'postgres.backup.retention': '9d',
  });
  assert.match(JSON.stringify(objects), /"retentionPolicy":"9d"/);
});

test('PG-20 while backups run, none holds what was erased 40 days ago', () => {
  const stores = postgres(WITH_BACKUP).filter(
    ({ kind }) => kind === 'ObjectStore',
  );
  const days = /"retentionPolicy":"(\d+)d"/.exec(JSON.stringify(stores))?.[1];
  assert.ok(days, 'the retention is a number of days');
  // A history of Temporal lasts up to 7 days; the full backup before the retention's beginning is
  // kept too, and an old one goes only after the next: one is taken each day.
  assert.ok(7 + 1 + Number(days) + 1 <= 40, `a retention of ${days} days`);
});
test.todo(
  'PG-20 a backup goes also when backups are off or the environment is gone',
);
test.todo('PG-7 the Collector may read the counts of the database');

/** An environment that real people's browsers trust, which the model stand-in is refused (KUB-34). */
const PUBLIC = { 'tls.localCa': 'false', modelStandIn: 'false' };
const NO_BACKUPS =
  /needs backups of its database.*postgres\.backup\.enabled.*postgres\.backup\.destinationPath/;

test.each([
  ['switched off', {}, NO_BACKUPS],
  [
    'without a place',
    { 'postgres.backup.enabled': 'true' },
    /needs backups of its database: set postgres\.backup\.destinationPath/,
  ],
  [
    'switched off with a place named',
    { 'postgres.backup.destinationPath': 's3://spec-backups/postgres' },
    /needs backups of its database: set postgres\.backup\.enabled/,
  ],
])(
  'PG-24 an environment that others trust is refused without backups: %s',
  (_case, values, refusal) => {
    const { status, stderr } = template('kind', { ...PUBLIC, ...values });
    assert.notEqual(status, 0);
    assert.match(stderr, refusal);
  },
);

test.each([
  ['backups', WITH_BACKUP],
  [
    'its database outside the cluster',
    {
      'services.postgres.mode': 'external',
      'services.temporal.mode': 'external',
      'services.temporal.external.address': 'temporal.spec.example:7233',
      'services.temporal.external.historyRetention': '72h',
    },
  ],
])(
  'PG-24 an environment that others trust renders with %s',
  (_case, values) => {
    const { status, stderr } = template('kind', { ...PUBLIC, ...values });
    assert.equal(status, 0, stderr);
  },
);

/** The archive of the lost server is `postgres`; the new one archives beside it. */
const RESTORE = {
  ...WITH_BACKUP,
  'postgres.backup.serverName': 'postgres-2',
  'postgres.restore.serverName': 'postgres',
};
const CHOSEN = '2027-01-02T03:04:05Z';

function recoveringClusterOf(values = {}) {
  const [cluster, ...others] = ofKind(postgres(values), RECOVERING_CLUSTER);
  assert.ok(cluster && others.length === 0);
  return cluster.spec;
}

test('PG-10 PG-25 a new cluster is begun from the backups, as it was at the chosen time', () => {
  const cluster = recoveringClusterOf({
    ...RESTORE,
    'postgres.restore.targetTime': CHOSEN,
  });
  const [archive, ...others] = cluster.externalClusters;
  assert.ok(archive && others.length === 0);
  assert.deepEqual(cluster.bootstrap.recovery, {
    source: archive.name,
    database: 'storyhand',
    owner: 'game_migrate',
    secret: { name: 'postgres-game-migrate' },
    recoveryTarget: { targetTime: CHOSEN },
  });
  assert.equal(archive.plugin.parameters.serverName, 'postgres');
  // Read from one name, archived under another: the old archive is not written into.
  const [writer] = cluster.plugins;
  assert.ok(writer?.isWALArchiver);
  assert.equal(writer.parameters.serverName, 'postgres-2');
  assert.equal(
    writer.parameters.barmanObjectName,
    archive.plugin.parameters.barmanObjectName,
  );
});

test('PG-25 without a time the restore goes as far as the archive does', () => {
  assert.equal(
    recoveringClusterOf(RESTORE).bootstrap.recovery.recoveryTarget,
    undefined,
  );
});

test.each([
  [
    'without backups',
    { 'postgres.restore.serverName': 'postgres' },
    /restore needs backups/,
  ],
  [
    'under the name it reads',
    { ...WITH_BACKUP, 'postgres.restore.serverName': 'postgres' },
    /set postgres\.backup\.serverName to a name/,
  ],
  [
    'under the name it reads, given twice',
    { ...RESTORE, 'postgres.backup.serverName': 'postgres' },
    /set postgres\.backup\.serverName to a name/,
  ],
  [
    'to a time, from no archive',
    { ...WITH_BACKUP, 'postgres.restore.targetTime': CHOSEN },
    /restore\.serverName is required/,
  ],
  [
    'to a time without its zone',
    { ...RESTORE, 'postgres.restore.targetTime': '2027-01-02T03:04:05' },
    /restore\.targetTime needs a zone/,
  ],
])('PG-25 a restore is refused %s', (_case, values, refusal) => {
  const { status, stderr } = template('kind', values);
  assert.notEqual(status, 0);
  assert.match(stderr, refusal);
});

/** Who may reach the database, as one entry for each source that the policy names. */
const admitted = (values: Record<string, string>) =>
  ofKind(postgres(values), NETWORK_POLICY).flatMap(({ spec }) =>
    spec.ingress.flatMap((rule) => rule.from ?? [{ everyone: true }]),
  );

test('PG-26 a restored database admits no application and no Temporal', () => {
  assert.deepEqual(admitted({ ...RESTORE, ...WITH_TEMPORAL }), [
    namespace('cnpg-system'),
    { podSelector: { matchLabels: { 'cnpg.io/cluster': 'postgres' } } },
    {
      podSelector: {
        matchLabels: { 'app.kubernetes.io/name': 'postgres-test' },
      },
    },
  ]);
});

test('PG-26 an opened restore admits the same programs as before', () => {
  assert.deepEqual(
    admitted({
      ...RESTORE,
      ...WITH_TEMPORAL,
      'postgres.restore.open': 'true',
    }),
    admitted({ ...WITH_BACKUP, ...WITH_TEMPORAL }),
  );
});

test.todo(
  'PG-19 what was erased since is erased again before anybody uses a restore',
);

test.todo(
  'PG-22 paid calls are reconciled before paid work starts on a restore',
);

test('PG-21 no setting gives up what was confirmed for speed', () => {
  const { parameters } = clusterOf().postgresql;
  assert.ok(parameters.max_connections, 'the settings are read');
  // On is the default of each, and a cluster that names none keeps it.
  for (const name of ['fsync', 'full_page_writes', 'synchronous_commit']) {
    assert.equal(parameters[name] ?? 'on', 'on', name);
  }
});

/** A value that the server's log may not hold. */
const PRIVATE = 'private-words-424242';

const docker = (...args: string[]) =>
  spawnSync('docker', args, { encoding: 'utf8' });

/** The log of a disposable server with `settings`, after it refused two statements that hold `PRIVATE`. */
async function logOfRefusals(settings: readonly string[]) {
  const name = `pg-log-${randomUUID()}`;
  const started = docker(
    'run',
    '-d',
    '--name',
    name,
    '--tmpfs',
    '/var/lib/postgresql',
    '-e',
    'POSTGRES_PASSWORD=local-test-only',
    'postgres:18.7-trixie',
    ...settings.flatMap((setting) => ['-c', setting]),
  );
  assert.equal(started.status, 0, started.stderr);
  try {
    const psql = (statement: string) =>
      docker(
        'exec',
        name,
        'psql',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        statement,
      );
    // Over TCP: during its first start the server listens on its socket only.
    await vi.waitFor(
      () => {
        assert.equal(
          psql(`
  SELECT
    1
`).status,
          0,
        );
      },
      {
        timeout: 30_000,
        interval: 200,
      },
    );
    // A refused row, and a value of the wrong type.
    for (const statement of [
      `CREATE TABLE once (words text CHECK (words IS NULL)); INSERT INTO once VALUES ('${PRIVATE}')`,
      `SELECT '${PRIVATE}'::int`,
    ]) {
      assert.match(psql(statement).stderr, /ERROR/);
    }
    const { stdout, stderr } = docker('logs', name);
    return `${stdout}${stderr}`;
  } finally {
    docker('rm', '-f', '-v', name);
  }
}

/** The settings that the release gives its server, and that the development file gives its own. */
const releaseSettings = () =>
  Object.entries(clusterOf().postgresql.parameters).map(
    ([name, value]) => `${name}=${value}`,
  );
const developmentSettings = () =>
  [
    ...readFileSync(join(root, '../../compose.yaml'), 'utf8').matchAll(
      /- -c\n\s+- (\S+)/g,
    ),
  ].map(([, setting = '']) => setting);

/** A server with `settings` writes its log, and no refused value into it. */
async function assertNothingRefusedIsLogged(settings: readonly string[]) {
  assert.ok(settings.length > 0, 'the settings are read');

  const log = await logOfRefusals(settings);

  assert.match(log, /database system is ready to accept connections/);
  assert.doesNotMatch(log, new RegExp(PRIVATE));
}

test(
  'PG-18 the release server writes no line about a refused statement',
  { timeout: 60_000 },
  () => assertNothingRefusedIsLogged(releaseSettings()),
);

test(
  'DEV-66 the development server writes no line about a refused statement',
  { timeout: 60_000 },
  () => assertNothingRefusedIsLogged(developmentSettings()),
);

/** The statements of an SQL text that make or close the record of statement costs. */
const recordStatements = (sql: string) =>
  sql
    .replaceAll(/^\s*--.*$/gm, '')
    .split(';')
    .map((statement) => statement.replaceAll(/\s+/g, ' ').trim())
    .filter((statement) =>
      /(pg_stat_statements|SCHEMA statements)/.test(statement),
    )
    .filter((statement) => !statement.includes('game_viewer'));

test('PG-23 the release records statement costs as development does, closed to the applications', () => {
  const cluster = clusterOf();
  // A setting of the module makes the operator load it and keep the extension.
  assert.equal(
    cluster.postgresql.parameters['pg_stat_statements.track_utility'],
    'off',
  );
  const development = recordStatements(
    readFileSync(join(root, '../development/data-viewer.sql'), 'utf8'),
  );
  assert.ok(development.length > 0, 'the statements are read');
  // Made before the operator's own CREATE EXTENSION, which leaves an installed one where it is.
  assert.deepEqual(
    recordStatements(
      cluster.bootstrap.initdb.postInitApplicationSQL.join(';\n'),
    ),
    development,
  );
});

test('PG-11 the release test runs a query as the runtime role', () => {
  const hooks = postgres().filter(
    ({ metadata }) => metadata.annotations['helm.sh/hook'] === 'test',
  );
  assert.equal(hooks.length, 1);
  assert.match(JSON.stringify(hooks[0]), /game-runtime/);
});

test.each(['0.0.0.0/0', '::/0'])(
  'PG-15 the server refuses unencrypted connections: %s',
  (network) => {
    assert.ok(
      clusterOf().postgresql.pg_hba.includes(
        `hostnossl all all ${network} reject`,
      ),
    );
  },
);
