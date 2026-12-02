// Shared offline NATIVE launcher world (D6-N03 T06). Test-only helper, not a test file. Every process, /proc, kubectl,
// PostgreSQL and Temporal seam is an in-memory fake or a temp directory. Composed from the same fakes the target
// admission and CLI proofs use, so the launcher proof drives the REAL admitTarget (forward/service/target checks).
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import * as T from './story-execution-fixture/target.mjs';
import { RUNTIME_RELATIONS } from './story-execution-fixture/database.mjs';
import {
  FIXTURE_RELATIONS,
  readFixtureSchemaSql,
} from './story-execution-fixture/schema.mjs';

export const RUN = '11111111-1111-4111-8111-111111111111';
export const SHA = 'a'.repeat(40);
const PID = 4242;
const TICKS = '987654';
const INODE = 55501;
export const CTX = 'kind-offscreen-dev';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const UID = process.getuid();
export const PM_START = '1790000000.123456';
const MIG = { name: 'mig_role', oid: 16402 };
const RUNR = { name: 'run_role', oid: 16403 };
export { RUNTIME_RELATIONS, FIXTURE_RELATIONS };

function statLine(ticks = TICKS, state = 'S') {
  // comm contains spaces and ')' to prove parsing after the final ')'.
  const f = Array.from({ length: 19 }, (_, i) => String(i + 4));
  f[19 - 4 + 0] = f[19 - 4];
  return `${PID} (kube ) ctl) ${state} ${['1', '1', '1', '0', '-1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'].join(' ')} ${ticks} 0`;
}
function netTcp(rows) {
  const head =
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode';
  return [
    head,
    ...rows.map(
      ([addr, port, st, inode], i) =>
        `   ${i}: ${addr}:${port} 00000000:0000 ${st} 00000000:00000000 00:00000000 00000000  1000        0 ${inode} 1 0 100 0 0 10 0`,
    ),
  ].join('\n');
}

export function nativeWorld(over = {}) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-native-')),
  );
  const home = path.join(root, 'home');
  const checkout = path.join(root, 'checkout');
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(checkout);
  const kubectlPath = path.join(root, 'kubectl');
  fs.writeFileSync(kubectlPath, 'bin', { mode: 0o755 });
  const kubeconfigPath = path.join(root, 'kubeconfig');
  const kubeBytes = 'apiVersion: v1\n';
  fs.writeFileSync(kubeconfigPath, kubeBytes, { mode: 0o600 });
  const pg = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: 'mig_role',
    migrationRoleOid: 16402,
    runtimeRole: 'run_role',
    runtimeRoleOid: 16403,
    migrationUrlFile: path.join(root, 'mig.url'),
    runtimeUrlFile: path.join(root, 'run.url'),
  };
  fs.writeFileSync(
    pg.migrationUrlFile,
    `postgresql://mig_role:pw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  fs.writeFileSync(
    pg.runtimeUrlFile,
    `postgresql://run_role:pw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  const forward = {
    pid: PID,
    startTicks: TICKS,
    localAddress: '127.0.0.1',
    localPort: 7233,
    kubectlPath,
    kubeconfigPath,
    kubeconfigSha: sha(kubeBytes),
  };
  const target = {
    ok: true,
    profileId: 'dev',
    clusterName: 'offscreen-dev',
    contextName: CTX,
    port: 18080,
    baselineUid: 'uid-baseline',
  };
  const manifest = {
    schema: 'story-execution-qualification.v1',
    sourceSha: SHA,
    runId: RUN,
    suite: 'transport',
    postgres: pg,
    temporal: { target, forward },
    authorization: {
      exclusiveDb: true,
      installSchemaAndGrants: true,
      nativeNamespaceAndOwnedRuns: true,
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
  const argv = T.expectedForwardArgv(forward, CTX);
  const files = {
    [`/proc/${PID}/stat`]: statLine(),
    [`/proc/${PID}/status`]: `Name:\tkubectl\nUid:\t${UID}\t${UID}\t${UID}\t${UID}\n`,
    [`/proc/${PID}/cmdline`]: Buffer.from(`${argv.join('\0')}\0`),
    [`/proc/${PID}/net/tcp`]: netTcp([['0100007F', '1C41', '0A', INODE]]),
    [`/proc/${PID}/net/tcp6`]: netTcp([]),
    '/proc/self/stat': statLine('111'),
  };
  const links = {
    [`/proc/${PID}/exe`]: kubectlPath,
    [`/proc/${PID}/ns/net`]: 'net:[4026531992]',
    '/proc/self/ns/net': 'net:[4026531992]',
    [`/proc/${PID}/fd/3`]: `socket:[${INODE}]`,
    [`/proc/${PID}/fd/4`]: 'anon_inode:[eventpoll]',
  };
  const w = {
    root,
    home,
    checkout,
    manifest,
    files,
    links,
    pg,
    forward,
    procUid: UID,
    calls: [],
    dbCalls: 0,
    dbIdentity: null,
  };
  w.proc = {
    readFile: (p) => {
      if (!(p in w.files)) throw new Error('ENOENT');
      const v = w.files[p];
      return Buffer.isBuffer(v) ? v : Buffer.from(v);
    },
    readlink: (p) => {
      if (!(p in w.links)) throw new Error('ENOENT');
      return w.links[p];
    },
    realpath: (p) => {
      if (!(p in w.links)) throw new Error('ENOENT');
      return w.links[p];
    },
    stat: (p) =>
      p === `/proc/${PID}`
        ? { uid: w.procUid }
        : fs.statSync(p.startsWith('/proc/') ? w.links[p] : p),
    lstat: (p) => fs.lstatSync(p),
    readdir: (p) => (p === `/proc/${PID}/fd` ? ['3', '4'] : []),
    uid: () => UID,
    pid: () => 7777,
  };
  const svc = {
    metadata: {
      name: 'temporal-frontend',
      namespace: 'offscreen-dev-temporal',
      uid: 'svc-uid',
    },
    spec: {
      ports: [{ port: 7233, protocol: 'TCP', targetPort: 7233, name: 'grpc' }],
    },
  };
  const slices = {
    items: [
      {
        metadata: {
          ownerReferences: [
            { kind: 'Service', name: 'temporal-frontend', uid: 'svc-uid' },
          ],
        },
        ports: [{ name: 'grpc', port: 7233, protocol: 'TCP' }],
        endpoints: [
          {
            conditions: { ready: true },
            targetRef: {
              kind: 'Pod',
              name: 'temporal-frontend-0',
              uid: 'pod-uid',
            },
          },
        ],
      },
    ],
  };
  w.svc = svc;
  w.slices = slices;
  w.baseRun = (command, args) => {
    w.calls.push([command, ...args]);
    const out = (o) => ({
      ok: true,
      status: 0,
      stdout: JSON.stringify(o),
      stderr: '',
      timedOut: false,
      missing: false,
    });
    if (command === kubectlPath) {
      if (args.includes('service')) return out(w.svc);
      if (args.some((a) => String(a).startsWith('endpointslices')))
        return out(w.slices);
    }
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: '',
      timedOut: false,
      missing: false,
    };
  };
  w.assertPlatformTarget = (id, { run }) => {
    assert.equal(id, 'dev');
    const r = run('kubectl', [
      '--context',
      CTX,
      'config',
      'view',
      '--minify',
      '-o',
      'json',
    ]);
    w.calls.push(['assert-ran', r.ok]);
    return { ...w.targetResult(target) };
  };
  w.targetResult = (t) => t;
  w.readDbIdentity = async () => {
    w.dbCalls += 1;
    return (
      w.dbIdentity ?? {
        systemIdentifier: pg.systemIdentifier,
        serverVersion: 180007,
        host: '127.0.0.1',
        port: 55432,
        database: 'offscreen_db_test',
        databaseOid: 16401,
        migrationRoleOid: 16402,
        runtimeRoleOid: 16403,
        otherSessions: 0,
      }
    );
  };
  Object.assign(w, over);
  return w;
}

export function catalog() {
  const c = {
    relations: [],
    grants: new Set(),
    connect: false,
    usage: false,
    otherSchemaCount: 0, // real projection: count(*)::int
    ended: 0,
    queries: [],
  };
  const identity = {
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
  };
  const fixtureSql = readFixtureSchemaSql();
  c.client = {
    async end() {
      c.ended += 1;
    },
    async query(text) {
      c.queries.push(text.slice(0, 40));
      const rows = (r) => ({ rows: r });
      if (text.startsWith('SELECT (SELECT system_identifier'))
        return rows([
          {
            systemIdentifier: '7123456789012345678',
            serverVersion: 180007,
            host: '127.0.0.1',
            port: 55432,
            database: 'offscreen_db_test',
            databaseOid: 16401,
            migrationRoleOid: MIG.oid,
            runtimeRoleOid: RUNR.oid,
            postmasterStart: PM_START,
            otherSessions: 0,
          },
        ]);
      if (text.startsWith('SELECT current_database() AS database'))
        return rows([identity]);
      if (text.includes('FROM pg_roles WHERE rolname = ANY')) {
        const flags = {
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
          rolreplication: false,
        };
        return rows([
          { name: MIG.name, oid: MIG.oid, ...flags },
          { name: RUNR.name, oid: RUNR.oid, ...flags },
        ]);
      }
      if (text.includes('FROM pg_auth_members')) return rows([{ n: 0 }]);
      if (text.startsWith('SELECT pg_has_role'))
        return rows([{ member: false }]);
      if (text.includes('relowner = $1')) return rows([{ n: 0 }]);
      if (text.includes('AS extra_schemas'))
        return rows([{ relations: c.relations.length, extra_schemas: 0 }]);
      if (text.includes('FROM pg_stat_activity')) return rows([{ n: 0 }]);
      if (text.includes('AS db_temp'))
        return rows([
          {
            connect: c.connect,
            db_create: false,
            db_temp: false,
            public_usage: c.usage,
            public_create: false,
            other_schema_count: c.otherSchemaCount,
          },
        ]);
      if (text.includes('AS grant_option'))
        return rows(
          c.relations.map((r) => {
            const has = (p) => c.grants.has(`${r}:${p}`);
            return {
              schema: 'public',
              name: r,
              owner_oid: MIG.oid,
              select: has('SELECT'),
              insert: has('INSERT'),
              update: has('UPDATE'),
              delete: false,
              truncate: false,
              references: false,
              trigger: false,
              maintain: false,
              grant_option: false,
            };
          }),
        );
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text)) return rows([]);
      if (text === fixtureSql) {
        c.relations.push(...FIXTURE_RELATIONS);
        return rows([]);
      }
      if (text.startsWith('GRANT CONNECT')) {
        c.connect = true;
        return rows([]);
      }
      if (text.startsWith('GRANT USAGE')) {
        c.usage = true;
        return rows([]);
      }
      const m = /^GRANT ([A-Z, ]+) ON TABLE public\."([a-z_]+)" TO/.exec(text);
      if (m) {
        for (const p of m[1].split(', ')) c.grants.add(`${m[2]}:${p}`);
        return rows([]);
      }
      throw new Error(`unexpected sql: ${text.slice(0, 60)}`);
    },
  };
  return c;
}
