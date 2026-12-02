// D06 E1 qualification target admission (test-only; no registry linkage, no ordinary app activation).
// Validates the closed protected manifest, verifies the operator-owned Temporal port-forward from exact Linux /proc
// evidence and an explicit kubeconfig, claims the exclusive per-database identity lease and creates the journal, all
// BEFORE any mutation. Every process, filesystem, kubectl and database seam is injected; this module never starts,
// stops or adopts a forward, never connects to a database or network, and refuses on any ambiguity.
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import process from 'node:process';
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createJournal } from './journal.mjs';

export class TargetRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'TargetRefusal';
    this.code = code;
  }
}
const refuse = (code) => {
  throw new TargetRefusal(code);
};

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA40 = /^[0-9a-f]{40}$/;
const SHA64 = /^[0-9a-f]{64}$/;
const ROLE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const SUITE = /^[a-z][a-z0-9-]{0,63}$/;
const UINT64 = /^(0|[1-9][0-9]{0,19})$/;
const MAX_STR = 4096;
export const TEMPORAL_NAMESPACE = 'offscreen-dev-temporal';
export const TEMPORAL_PORT = 7233;
export const SERVER_VERSION_NUM = 180007;
export const DATABASE = 'offscreen_db_test';

const KEYS = {
  top: [
    'schema',
    'sourceSha',
    'runId',
    'suite',
    'postgres',
    'temporal',
    'authorization',
    'leasePath',
    'journalPath',
  ],
  postgres: [
    'systemIdentifier',
    'serverVersion',
    'host',
    'port',
    'database',
    'databaseOid',
    'migrationRole',
    'migrationRoleOid',
    'runtimeRole',
    'runtimeRoleOid',
    'migrationUrlFile',
    'runtimeUrlFile',
  ],
  temporal: ['target', 'forward'],
  target: [
    'ok',
    'profileId',
    'clusterName',
    'contextName',
    'port',
    'baselineUid',
  ],
  forward: [
    'pid',
    'startTicks',
    'localAddress',
    'localPort',
    'kubectlPath',
    'kubeconfigPath',
    'kubeconfigSha',
  ],
  authorization: [
    'exclusiveDb',
    'installSchemaAndGrants',
    'nativeNamespaceAndOwnedRuns',
  ],
};

const isObj = (v) =>
  v !== null &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.getPrototypeOf(v) === Object.prototype;
const str = (v) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= MAX_STR &&
  !v.includes('\0');
const posInt = (v) => Number.isSafeInteger(v) && v > 0;
const absPath = (v) => str(v) && path.isAbsolute(v) && path.normalize(v) === v;

function closed(obj, keys) {
  if (!isObj(obj)) refuse('manifest-shape');
  const actual = Object.keys(obj);
  if (
    actual.length !== keys.length ||
    !keys.every((k) => Object.hasOwn(obj, k))
  )
    refuse('manifest-keys');
}

/**
 * Strict closed-object manifest check. Pure: no file access.
 * @param {unknown} m
 * @param {{ suite: string, native: boolean, authorizeDisposable: boolean, home: string, checkout: string }} ctx
 */
export function validateManifest(
  m,
  { suite, native, authorizeDisposable, home, checkout },
) {
  if (authorizeDisposable !== true) refuse('missing-cli-authorization');
  if (!SUITE.test(suite ?? '')) refuse('suite-invalid');
  closed(m, KEYS.top);
  if (m.schema !== 'story-execution-qualification.v1')
    refuse('manifest-schema');
  if (!SHA40.test(m.sourceSha ?? '')) refuse('manifest-source-sha');
  if (!UUID_V4.test(m.runId ?? '')) refuse('manifest-run-id');
  if (m.suite !== suite) refuse('manifest-suite');

  const pg = m.postgres;
  closed(pg, KEYS.postgres);
  if (
    !UINT64.test(pg.systemIdentifier ?? '') ||
    BigInt(pg.systemIdentifier) >= 2n ** 64n
  )
    refuse('pg-system-identifier');
  if (pg.serverVersion !== SERVER_VERSION_NUM) refuse('pg-server-version');
  if (pg.host !== '127.0.0.1') refuse('pg-host');
  if (!Number.isInteger(pg.port) || pg.port < 1 || pg.port > 65535)
    refuse('pg-port');
  if (pg.database !== DATABASE) refuse('pg-database');
  for (const k of ['databaseOid', 'migrationRoleOid', 'runtimeRoleOid'])
    if (!posInt(pg[k])) refuse('pg-oid');
  for (const k of ['migrationRole', 'runtimeRole'])
    if (!ROLE.test(pg[k] ?? '')) refuse('pg-role-name');
  if (
    pg.migrationRole === pg.runtimeRole ||
    pg.migrationRoleOid === pg.runtimeRoleOid
  )
    refuse('pg-roles-not-distinct');
  for (const k of ['migrationUrlFile', 'runtimeUrlFile'])
    if (!absPath(pg[k])) refuse('pg-url-file-path');
  if (pg.migrationUrlFile === pg.runtimeUrlFile)
    refuse('pg-url-files-not-distinct');

  const a = m.authorization;
  closed(a, KEYS.authorization);
  if (a.exclusiveDb !== true || a.installSchemaAndGrants !== true)
    refuse('authorization-db');
  if (typeof a.nativeNamespaceAndOwnedRuns !== 'boolean')
    refuse('authorization-native-type');
  if (a.nativeNamespaceAndOwnedRuns !== (native === true))
    refuse('authorization-native');

  if (native) {
    const t = m.temporal;
    closed(t, KEYS.temporal);
    closed(t.target, KEYS.target);
    closed(t.forward, KEYS.forward);
    const tg = t.target;
    if (tg.ok !== true || tg.profileId !== 'dev') refuse('target-profile');
    for (const k of ['clusterName', 'contextName', 'baselineUid'])
      if (!str(tg[k])) refuse('target-field');
    if (!posInt(tg.port)) refuse('target-port');
    const f = t.forward;
    if (!posInt(f.pid)) refuse('forward-pid');
    if (!/^[1-9][0-9]{0,19}$/.test(f.startTicks ?? ''))
      refuse('forward-start-ticks');
    if (f.localAddress !== '127.0.0.1' || f.localPort !== TEMPORAL_PORT)
      refuse('forward-listener');
    if (!absPath(f.kubectlPath) || !absPath(f.kubeconfigPath))
      refuse('forward-path');
    if (!SHA64.test(f.kubeconfigSha ?? '')) refuse('forward-kubeconfig-sha');
  } else if (m.temporal !== null) {
    refuse('sql-suite-temporal-not-null');
  }

  const expectedLease = path.join(
    home,
    '.offscreen',
    'qualification',
    'db-claims',
    `${pg.systemIdentifier}-${pg.databaseOid}`,
  );
  if (m.leasePath !== expectedLease) refuse('lease-path');
  const runDir = path.join(checkout, '.offscreen', 'qualification', m.runId);
  if (!absPath(m.journalPath) || path.dirname(m.journalPath) !== runDir)
    refuse('journal-path');
  return m;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Protected owner-only regular non-symlink file check; returns bytes. */
function readProtected(fs, p, uid, code) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch {
    refuse(`${code}-unreadable`);
  }
  if (st.isSymbolicLink() || !st.isFile()) refuse(`${code}-not-regular`);
  if ((st.mode & 0o777) !== 0o600) refuse(`${code}-mode`);
  if (st.uid !== uid) refuse(`${code}-owner`);
  let real;
  try {
    real = fs.realpathSync(p);
  } catch {
    refuse(`${code}-unreadable`);
  }
  if (real !== p) refuse(`${code}-symlink-path`);
  return fs.readFileSync(p);
}

/**
 * Exactly one protected URL, same DB/host/port/role, no options. The URL (and password) is never returned.
 */
export function verifyUrlFile(fs, file, pg, role, uid) {
  const text = readProtected(fs, file, uid, 'url-file').toString('utf8');
  const lines = text.replace(/\n$/, '');
  if (lines.length === 0 || lines.includes('\n') || lines.includes('\r'))
    refuse('url-file-not-single');
  let u;
  try {
    u = new URL(lines);
  } catch {
    refuse('url-file-malformed');
  }
  if (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:')
    refuse('url-scheme');
  if (u.hostname !== pg.host || Number(u.port) !== pg.port)
    refuse('url-host-port');
  if (u.pathname !== `/${pg.database}`) refuse('url-database');
  if (decodeURIComponent(u.username) !== role) refuse('url-role');
  if (u.search !== '' || u.hash !== '') refuse('url-options');
  if (lines.includes(',')) refuse('url-alternate-host');
  return true;
}

// ---------- /proc evidence ----------

export function defaultProc(fs = nodeFs) {
  return {
    readFile: (p) => fs.readFileSync(p),
    readlink: (p) => fs.readlinkSync(p),
    realpath: (p) => fs.realpathSync(p),
    stat: (p) => fs.statSync(p),
    lstat: (p) => fs.lstatSync(p),
    readdir: (p) => fs.readdirSync(p),
    uid: () => process.getuid(),
    pid: () => process.pid,
  };
}

/** Field 22 (starttime) parsed after the final ')' so comm cannot shift fields; returns {state,startTicks}. */
export function parseProcStat(text) {
  const close = text.lastIndexOf(')');
  if (close < 0) refuse('proc-stat-malformed');
  const rest = text.slice(close + 2).split(' ');
  const state = rest[0];
  const ticks = rest[19];
  if (!/^[A-Za-z]$/.test(state ?? '') || !/^[0-9]+$/.test(ticks ?? ''))
    refuse('proc-stat-malformed');
  return { state, startTicks: ticks };
}

/** Parse /proc/<pid>/net/tcp(6) text into LISTEN entries. */
export function parseProcNetTcp(text, family) {
  const lines = text
    .split('\n')
    .slice(1)
    .filter((l) => l.trim().length > 0);
  const out = [];
  for (const line of lines) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10) refuse('proc-net-malformed');
    const m = /^([0-9A-Fa-f]+):([0-9A-Fa-f]{4})$/.exec(f[1]);
    if (!m || (family === 4 ? m[1].length !== 8 : m[1].length !== 32))
      refuse('proc-net-malformed');
    if (f[3].toUpperCase() !== '0A') continue;
    out.push({
      family,
      address: m[1].toUpperCase(),
      port: parseInt(m[2], 16),
      inode: Number(f[9]),
    });
  }
  return out;
}
const LOOPBACK_V4_LE = '0100007F';

/** The exact kubectl argv the operator forward must have been started with. */
export function expectedForwardArgv(forward, contextName) {
  return [
    forward.kubectlPath,
    '--kubeconfig',
    forward.kubeconfigPath,
    '--context',
    contextName,
    '-n',
    TEMPORAL_NAMESPACE,
    'port-forward',
    '--address',
    '127.0.0.1',
    'service/temporal-frontend',
    `${TEMPORAL_PORT}:${TEMPORAL_PORT}`,
  ];
}

function probeOnce({ forward, contextName, proc, fs }) {
  const uid = proc.uid();
  const base = `/proc/${forward.pid}`;
  let stat;
  let status;
  let cmdline;
  let exe;
  let exeStat;
  let kubectlStat;
  let ns;
  let selfNs;
  let tcp;
  let tcp6;
  let fds;
  try {
    stat = parseProcStat(proc.readFile(`${base}/stat`).toString('latin1'));
    status = proc.readFile(`${base}/status`).toString('utf8');
    cmdline = proc.readFile(`${base}/cmdline`);
    exe = proc.realpath(`${base}/exe`);
    exeStat = proc.stat(`${base}/exe`);
    kubectlStat = proc.stat(forward.kubectlPath);
    ns = proc.readlink(`${base}/ns/net`);
    selfNs = proc.readlink('/proc/self/ns/net');
    tcp = proc.readFile(`${base}/net/tcp`).toString('utf8');
    tcp6 = proc.readFile(`${base}/net/tcp6`).toString('utf8');
    fds = proc
      .readdir(`${base}/fd`)
      .map((n) => proc.readlink(`${base}/fd/${n}`));
  } catch (e) {
    if (e instanceof TargetRefusal) throw e;
    refuse('forward-proc-unreadable');
  }
  if (stat.startTicks !== forward.startTicks) refuse('forward-pid-reused');
  if (stat.state === 'Z' || stat.state === 'X' || stat.state === 'x')
    refuse('forward-process-dead');
  const uidLine = /^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/m.exec(status);
  if (!uidLine || uidLine.slice(1).some((v) => Number(v) !== uid))
    refuse('forward-uid');
  if (proc.stat(base).uid !== uid) refuse('forward-dir-uid');
  if (ns !== selfNs || !/^net:\[\d+\]$/.test(ns)) refuse('forward-netns');
  if (
    exe !== forward.kubectlPath ||
    exeStat.dev !== kubectlStat.dev ||
    exeStat.ino !== kubectlStat.ino
  )
    refuse('forward-exe');
  const lst = proc.lstat(forward.kubectlPath);
  if (lst.isSymbolicLink() || !lst.isFile()) refuse('forward-kubectl-path');
  const want = Buffer.from(
    `${expectedForwardArgv(forward, contextName).join('\0')}\0`,
  );
  if (!Buffer.isBuffer(cmdline) || !cmdline.equals(want))
    refuse('forward-argv');

  const listeners = [
    ...parseProcNetTcp(tcp, 4),
    ...parseProcNetTcp(tcp6, 6),
  ].filter((l) => l.port === TEMPORAL_PORT);
  if (listeners.length !== 1) refuse('forward-listener-count');
  const [l] = listeners;
  if (l.family !== 4 || l.address !== LOOPBACK_V4_LE)
    refuse('forward-listener-address');
  if (!Number.isSafeInteger(l.inode) || l.inode <= 0)
    refuse('forward-socket-inode');
  if (!fds.includes(`socket:[${l.inode}]`)) refuse('forward-socket-not-owned');

  const kubeBytes = readProtected(
    fs,
    forward.kubeconfigPath,
    uid,
    'kubeconfig',
  );
  if (sha256(kubeBytes) !== forward.kubeconfigSha)
    refuse('forward-kubeconfig-sha-mismatch');
  return {
    pid: forward.pid,
    startTicks: stat.startTicks,
    socketInode: l.inode,
    netns: ns,
    kubeconfigSha: forward.kubeconfigSha,
  };
}

/**
 * Verify the existing operator-owned forward. Probes twice and requires identical incarnation/socket so a race or
 * PID reuse between reads refuses. Never starts, kills or adopts the process.
 */
export function verifyForward({
  forward,
  contextName,
  proc = defaultProc(),
  fs = nodeFs,
}) {
  const first = probeOnce({ forward, contextName, proc, fs });
  const second = probeOnce({ forward, contextName, proc, fs });
  if (JSON.stringify(first) !== JSON.stringify(second))
    refuse('forward-changed-during-probe');
  return Object.freeze(first);
}

// ---------- explicit kubeconfig kubectl adapter and Temporal service ----------

/** Prepend the same explicit --kubeconfig to every kubectl call; other commands keep the base runner. */
export function makeExplicitKubeconfigRun({
  kubectlPath,
  kubeconfigPath,
  baseRun,
}) {
  return (command, args, options) => {
    if (command !== 'kubectl') return baseRun(command, args, options);
    if (
      args.some(
        (a) => a === '--kubeconfig' || String(a).startsWith('--kubeconfig='),
      )
    )
      refuse('kubectl-kubeconfig-override');
    return baseRun(
      kubectlPath,
      ['--kubeconfig', kubeconfigPath, ...args],
      options,
    );
  };
}

function kubeJson(run, contextName, args, code) {
  const r = run('kubectl', [
    '--context',
    contextName,
    '-n',
    TEMPORAL_NAMESPACE,
    'get',
    ...args,
    '-o',
    'json',
  ]);
  if (!r.ok) refuse(`${code}-unreadable`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    refuse(`${code}-malformed`);
  }
}

/** Read-only: Service/temporal-frontend UID, TCP 7233, and a ready Pod-targeted endpoint for the same service UID. */
export function verifyTemporalService({ run, contextName }) {
  const svc = kubeJson(
    run,
    contextName,
    ['service', 'temporal-frontend'],
    'service',
  );
  const uid = svc?.metadata?.uid;
  if (
    svc?.metadata?.name !== 'temporal-frontend' ||
    svc?.metadata?.namespace !== TEMPORAL_NAMESPACE ||
    !str(uid)
  )
    refuse('service-identity');
  const port = (svc.spec?.ports ?? []).find(
    (p) => p.port === TEMPORAL_PORT && (p.protocol ?? 'TCP') === 'TCP',
  );
  if (!port) refuse('service-port');
  const list = kubeJson(
    run,
    contextName,
    [
      'endpointslices.discovery.k8s.io',
      '-l',
      'kubernetes.io/service-name=temporal-frontend',
    ],
    'endpointslices',
  );
  const target = port.targetPort ?? port.port;
  const matches = [];
  for (const slice of list?.items ?? []) {
    if (
      !(slice.metadata?.ownerReferences ?? []).some(
        (o) =>
          o.kind === 'Service' &&
          o.name === 'temporal-frontend' &&
          o.uid === uid,
      )
    )
      continue;
    const sp = (slice.ports ?? []).find(
      (p) =>
        (p.protocol ?? 'TCP') === 'TCP' &&
        (typeof target === 'number'
          ? p.port === target
          : p.name === port.name || p.name === target),
    );
    if (!sp || !Number.isInteger(sp.port)) continue;
    for (const ep of slice.endpoints ?? []) {
      if (
        ep.conditions?.ready === true &&
        ep.targetRef?.kind === 'Pod' &&
        str(ep.targetRef.name)
      ) {
        matches.push({
          pod: ep.targetRef.name,
          podUid: ep.targetRef.uid ?? null,
          port: sp.port,
        });
      }
    }
  }
  if (matches.length === 0) refuse('service-endpoint');
  return Object.freeze({ serviceUid: uid, endpoints: Object.freeze(matches) });
}

// ---------- exclusive DB identity lease ----------

function fsyncPath(fs, p) {
  const fd = fs.openSync(p, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function ensureLeaseParent(fs, leasePath, uid) {
  const parent = path.dirname(leasePath);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(parent);
  if (
    st.isSymbolicLink() ||
    !st.isDirectory() ||
    st.uid !== uid ||
    (st.mode & 0o777) !== 0o700
  )
    refuse('lease-parent-unsafe');
  if (fs.realpathSync(parent) !== parent) refuse('lease-parent-symlink');
}

/** Atomically claim the stable identity directory then write the owner record; EEXIST always refuses. */
export function claimDbIdentityLease({ leasePath, record, uid, fs = nodeFs }) {
  ensureLeaseParent(fs, leasePath, uid);
  try {
    fs.mkdirSync(leasePath, { mode: 0o700 });
  } catch (e) {
    if (e?.code === 'EEXIST') refuse('lease-exists');
    refuse('lease-claim-failed');
  }
  const file = path.join(leasePath, 'owner.json');
  const body = `${JSON.stringify(record)}\n`;
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    fs.writeSync(fd, body);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fsyncPath(fs, leasePath);
  fsyncPath(fs, path.dirname(leasePath));
  return { file, bodySha: sha256(body) };
}

export function readLeaseRecord({ leasePath, uid, fs = nodeFs }) {
  const file = path.join(leasePath, 'owner.json');
  const bytes = readProtected(fs, file, uid, 'lease-record');
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return refuse('lease-record-malformed');
  }
}

// ---------- admission ----------

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Admit one disposable target. Order: manifest/authorization, protected files, native forward + target + service
 * (read-only, native only), actual DB identity, lease claim, journal creation. Nothing mutates before the lease.
 *
 * deps (all injected): proc, fs, home, checkout, baseRun, assertPlatformTarget, readDbIdentity (async, read-only
 * metadata only; returns the catalog identity incl. otherSessions), now.
 */
export async function admitTarget({
  manifestObject,
  suite,
  native,
  authorizeDisposable,
  deps,
}) {
  const fs = deps.fs ?? nodeFs;
  const proc = deps.proc ?? defaultProc(fs);
  const home = deps.home ?? os.homedir();
  const checkout = deps.checkout;
  const uid = proc.uid();
  const m = validateManifest(manifestObject, {
    suite,
    native,
    authorizeDisposable,
    home,
    checkout,
  });
  const pg = m.postgres;
  verifyUrlFile(fs, pg.migrationUrlFile, pg, pg.migrationRole, uid);
  verifyUrlFile(fs, pg.runtimeUrlFile, pg, pg.runtimeRole, uid);

  let runner = null;
  let forwardEvidence = null;
  let serviceEvidence = null;
  const nativeCheck = () => {
    const t = m.temporal;
    const ev = verifyForward({
      forward: t.forward,
      contextName: t.target.contextName,
      proc,
      fs,
    });
    const run = makeExplicitKubeconfigRun({
      kubectlPath: t.forward.kubectlPath,
      kubeconfigPath: t.forward.kubeconfigPath,
      baseRun: deps.baseRun,
    });
    const target = deps.assertPlatformTarget('dev', { run });
    const want = t.target;
    const got = {
      ok: target?.ok,
      profileId: target?.profileId,
      clusterName: target?.clusterName,
      contextName: target?.contextName,
      port: target?.port,
      baselineUid: target?.baselineUid,
    };
    if (!eq(got, want)) refuse('target-mismatch');
    const service = verifyTemporalService({
      run,
      contextName: want.contextName,
    });
    return { run, ev, service };
  };
  if (native) {
    const r = nativeCheck();
    runner = r.run;
    forwardEvidence = r.ev;
    serviceEvidence = r.service;
  }

  const id = await deps.readDbIdentity();
  const expectId = {
    systemIdentifier: pg.systemIdentifier,
    serverVersion: pg.serverVersion,
    host: pg.host,
    port: pg.port,
    database: pg.database,
    databaseOid: pg.databaseOid,
    migrationRoleOid: pg.migrationRoleOid,
    runtimeRoleOid: pg.runtimeRoleOid,
  };
  const gotId = Object.fromEntries(
    Object.keys(expectId).map((k) => [k, id?.[k]]),
  );
  if (!eq(gotId, expectId)) refuse('db-identity-mismatch');
  if (id.otherSessions !== 0) refuse('db-other-borrowers');

  const self = parseProcStat(
    proc.readFile('/proc/self/stat').toString('latin1'),
  );
  const manifestSha = sha256(JSON.stringify(m));
  const record = {
    schema: 'story-execution-qualification-lease.v1',
    sourceSha: m.sourceSha,
    runId: m.runId,
    suite: m.suite,
    manifestSha,
    pid: proc.pid(),
    startTicks: self.startTicks,
    phase: 'admitted',
  };
  claimDbIdentityLease({ leasePath: m.leasePath, record, uid, fs });
  const journal = createJournal({
    journalPath: m.journalPath,
    runId: m.runId,
    checkout,
    fs,
  });
  journal.outcome(
    journal.intent('admission', {
      runId: m.runId,
      manifestSha,
      suite: m.suite,
      native,
    }),
    'admission',
    { leaseSha: sha256(JSON.stringify(record)) },
  );

  const recheckLease = () => {
    const cur = readLeaseRecord({ leasePath: m.leasePath, uid, fs });
    if (!eq(cur, record)) refuse('lease-record-changed');
  };

  const recheckNative = () => {
    if (!native) refuse('sql-suite-no-native');
    recheckLease();
    const r = nativeCheck();
    if (
      r.ev.socketInode !== forwardEvidence.socketInode ||
      r.ev.startTicks !== forwardEvidence.startTicks
    )
      refuse('forward-incarnation-changed');
    if (r.service.serviceUid !== serviceEvidence.serviceUid)
      refuse('service-changed');
    return r;
  };
  /** Journal the fresh-namespace create intent only after fresh read-only preflight and lease recheck. */
  const journalNamespaceIntent = (fields) => {
    if (!native || m.authorization.nativeNamespaceAndOwnedRuns !== true)
      refuse('missing-native-authorization');
    recheckNative();
    return journal.intent('namespace-create', fields);
  };

  return Object.freeze({
    manifest: m,
    journal,
    forward: forwardEvidence,
    service: serviceEvidence,
    run: runner,
    recheckLease,
    recheckNative,
    journalNamespaceIntent,
  });
}
