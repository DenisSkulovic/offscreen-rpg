/**
 * Native proof supervisor (LIB-E1-12 T01).
 *
 * Importing this module, parsing arguments, --help and invalid arguments never connect and never
 * start a subprocess. Every connecting/mutating step requires an authorizeTarget() brand from the
 * compiled guard module. There is no fallback target, provisioning or cleanup path.
 */
import { randomUUID } from 'node:crypto';
import { spawn as nodeSpawn, spawnSync as nodeSpawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TARGET_MODULE = path.resolve(__dirname, '../test-dist/fixtures/native-target.js');
const JOURNEY_MODULE = path.resolve(__dirname, '../test-dist/fixtures/native-journey.js');
const SCHEMA_MODULE = path.resolve(__dirname, '../test-dist/fixtures/schema.js');
const POLICY_MODULE = path.resolve(__dirname, '../test-dist/fixtures/native-policy.js');
const OBSERVATIONS_MODULE = path.resolve(__dirname, '../test-dist/fixtures/native-observations.js');
const RUNNER_SCRIPT = __filename;

const WORKER_IPC_ENV = 'OFFSCREEN_LIBRARY_NATIVE_IPC';
const SESSION_NONCE_ENV = 'OFFSCREEN_LIBRARY_NATIVE_SESSION_NONCE';
const DEADLINE_EPOCH_ENV = 'OFFSCREEN_LIBRARY_NATIVE_DEADLINE_EPOCH_MS';
const CHECKPOINT_ENV = 'OFFSCREEN_LIBRARY_NATIVE_CHECKPOINT';

export const RUN_DEADLINE_MS_EXPORT = 45 * 60 * 1000;
export const BARRIER_DEADLINE_MS_EXPORT = 15_000;
export const SIGKILL_AFTER_MS_EXPORT = 5_000;
const ALLOWED_COMMANDS = new Set(['git', 'docker', 'kubectl']);

export const USAGE = [
  'usage: node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase preflight',
  '       node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase run|resume (--case <case-id> | --group <A2|A3|A4|A5|A6|A7|journey|stress>)',
  '  stress also requires --journey-manifest <absolute-manifest-of-the-separate-journey-target>',
  '  --help    print this text and exit (no connection, no subprocess)',
  'There is no cleanup, provisioning or default-target option. Cleanup is a separate owner operation.',
].join('\n');

export class RunnerUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RunnerUsageError';
  }
}

/** Strict, side-effect-free argv parser. Unknown, repeated or incomplete arguments throw. */
export function parseRunnerArgv(argv) {
  const out = { help: false };
  const seen = new Set();
  const take = (flag, value) => {
    if (seen.has(flag)) throw new RunnerUsageError(`repeated ${flag}`);
    if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
      throw new RunnerUsageError(`${flag} requires a value`);
    }
    seen.add(flag);
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
    } else if (arg === '--manifest') {
      out.manifest = take(arg, argv[(i += 1)]);
    } else if (arg === '--phase') {
      out.phase = take(arg, argv[(i += 1)]);
    } else if (arg === '--case') {
      out.case = take(arg, argv[(i += 1)]);
    } else if (arg === '--group') {
      out.group = take(arg, argv[(i += 1)]);
    } else if (arg === '--journey-manifest') {
      out.journeyManifest = take(arg, argv[(i += 1)]);
    } else if (arg === '--session-nonce') {
      out.sessionNonce = take(arg, argv[(i += 1)]);
    } else if (arg === '--worker') {
      if (out.worker) throw new RunnerUsageError('repeated --worker');
      out.worker = true;
    } else {
      throw new RunnerUsageError(`unknown argument ${String(arg).slice(0, 40)}`);
    }
  }
  if (out.help) return out;
  if (out.phase !== undefined && !['preflight', 'run', 'resume'].includes(out.phase)) {
    throw new RunnerUsageError('phase must be preflight, run, or resume');
  }
  if (out.worker) {
    if (!out.phase || !out.sessionNonce) throw new RunnerUsageError('worker requires --phase and --session-nonce');
    if (out.phase === 'preflight') throw new RunnerUsageError('worker has no preflight phase');
  } else if (out.sessionNonce) {
    throw new RunnerUsageError('--session-nonce is worker-only');
  }
  if (!out.manifest || !path.isAbsolute(out.manifest)) throw new RunnerUsageError('manifest must be an absolute path');
  if (!out.phase) throw new RunnerUsageError('phase is required');
  const selecting = out.phase !== 'preflight';
  if (!selecting && (out.case !== undefined || out.group !== undefined || out.journeyManifest !== undefined)) {
    throw new RunnerUsageError('preflight takes no case/group selection');
  }
  if (selecting) {
    if (out.case === undefined && out.group === undefined) throw new RunnerUsageError('selection-missing: exactly one of --case or --group is required');
    if (out.case !== undefined && out.group !== undefined) throw new RunnerUsageError('selection-multiple: --case and --group are exclusive');
    if (out.group === 'stress' || (out.case !== undefined && out.case.startsWith('a7-plan-'))) {
      if (out.journeyManifest === undefined || !path.isAbsolute(out.journeyManifest)) {
        throw new RunnerUsageError('stress requires an absolute --journey-manifest');
      }
    } else if (out.journeyManifest !== undefined) {
      throw new RunnerUsageError('--journey-manifest is for the stress selection only');
    }
  }
  return out;
}

export function createMonotonicDeadline(deadlineMs, now = () => performance.now()) {
  const endsAt = now() + deadlineMs;
  return {
    remainingMs: () => Math.max(0, endsAt - now()),
    expired: () => now() >= endsAt,
    assertNotExpired(code = 'deadline-expired') {
      if (now() >= endsAt) throw Object.assign(new Error(code), { code });
    },
  };
}

const expiredResult = () => ({
  status: null, signal: null, stdout: '', stderr: '',
  error: Object.assign(new Error('deadline-expired'), { code: 'deadline-expired' }),
});

/** spawnSync with no shell, bounded by min(barrier, remaining run deadline). */
export function spawnSyncWithinDeadline(spawnSync, command, argv, deadline) {
  if (deadline.expired() || deadline.remainingMs() === 0) return expiredResult();
  return spawnSync(command, [...argv], {
    encoding: 'utf8',
    timeout: Math.min(deadline.remainingMs(), BARRIER_DEADLINE_MS_EXPORT),
    shell: false,
    maxBuffer: 4 * 1024 * 1024,
  });
}

/**
 * Own one child until its actual exit event. On deadline: SIGTERM, SIGKILL after killAfterMs, then
 * await the real exit; the outcome is always a deadline hold with uncertain remote effect, never
 * success. No Promise.race: the promise settles only from the child's own exit/spawn error.
 */
export function runOwnedChildToExit(spawn, command, argv, options, deadline, killAfterMs = SIGKILL_AFTER_MS_EXPORT, onChild = undefined) {
  return new Promise((resolve) => {
    let child;
    let timedOut = false;
    let done = false;
    let killTimer;
    let deadlineTimer;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(killTimer);
      clearTimeout(deadlineTimer);
      resolve(result);
    };
    try {
      child = spawn(command, [...argv], { shell: false, ...options });
    } catch (error) {
      finish({ ok: false, reason: 'spawn-failed', error, uncertainRemote: false, exited: false });
      return;
    }
    if (onChild) onChild(child);
    deadlineTimer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* already gone */ }
      }, killAfterMs);
    }, deadline.remainingMs());
    child.on('error', (error) => {
      if (child.pid === undefined) finish({ ok: false, reason: 'spawn-error', error, uncertainRemote: false, exited: false });
    });
    child.on('exit', (code, signal) => {
      finish(timedOut
        ? { ok: false, reason: 'deadline', exitCode: code, signal, uncertainRemote: true, exited: true, pid: child.pid }
        : { ok: code === 0, reason: code === 0 ? 'exit' : 'nonzero-exit', exitCode: code, signal, uncertainRemote: false, exited: true, pid: child.pid });
    });
  });
}

/** Offline deadline probe: a local node child that never exits on its own. */
export function runLocalNodeChildPastDeadline(spawn = nodeSpawn, deadlineMs = 40, killAfterMs = 100) {
  return runOwnedChildToExit(
    spawn, process.execPath, ['-e', 'setTimeout(() => {}, 60000)'],
    { stdio: 'ignore' }, createMonotonicDeadline(deadlineMs), killAfterMs,
  );
}

/**
 * Start an owned port-forward child and resolve only on its exact forwarding-ready line. Fails on
 * early exit, conflict output or the ready deadline; kills only its own child. No fallback port.
 */
export function startOwnedPortForward({ spawn = nodeSpawn, command, argv, localPort, servicePort, readyMs = 15_000, killAfterMs = SIGKILL_AFTER_MS_EXPORT }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...argv], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const ready = `Forwarding from 127.0.0.1:${localPort} -> ${servicePort}`;
    let buffer = '';
    let settled = false;
    let timer;
    let exited = false;
    let notifyExit = () => {};
    const exitObserved = new Promise((r) => { notifyExit = r; });
    // Stops ONLY this owned child and resolves from its actual exit event; exited:false means the exit was
    // NOT observed (the caller must HOLD and never launch a next worker over a possibly live forward).
    const stopOwned = async () => {
      if (exited) return { exited: true };
      const waitFor = (ms) => new Promise((r) => { const tm = setTimeout(() => r(false), ms); exitObserved.then(() => { clearTimeout(tm); r(true); }); });
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
      if (await waitFor(killAfterMs)) return { exited: true };
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
      return { exited: await waitFor(killAfterMs) };
    };
    const fail = (message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill('SIGTERM'); } catch { /* gone */ }
      reject(new Error(message));
    };
    timer = setTimeout(() => fail('port-forward-ready-timeout'), readyMs);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.length > 8192) buffer = buffer.slice(-8192);
      if (!settled && buffer.split('\n').some((line) => line.trim() === ready)) {
        settled = true;
        clearTimeout(timer);
        resolve({ child, stop: stopOwned });
      }
    });
    child.stderr.on('data', (chunk) => {
      if (/address already in use|unable to listen|error/i.test(chunk.toString('utf8'))) fail('port-forward-conflict');
    });
    child.on('error', () => fail('port-forward-spawn-error'));
    child.on('exit', () => { exited = true; notifyExit(); fail('port-forward-exited'); });
  });
}

async function loadTarget() {
  return import(pathToFileURL(TARGET_MODULE).href);
}

function realExec(deadline) {
  return (command, argv) => {
    if (!ALLOWED_COMMANDS.has(command)) {
      return { status: null, stdout: '', stderr: '', error: { code: 'command-not-allowed' } };
    }
    const r = spawnSyncWithinDeadline(nodeSpawnSync, command, argv, deadline);
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error ? { code: r.error.code } : undefined };
  };
}

async function realPgIdentity(url, sql) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000,
    query_timeout: 5000,
  });
  await client.connect();
  try {
    const results = await client.query({ text: sql, rowMode: 'array' });
    const list = Array.isArray(results) ? results : [results];
    const hit = list.find((r) => Array.isArray(r.rows) && r.rows.length === 1 && r.rows[0].length === 7);
    if (!hit) throw new Error('identity row absent');
    return hit.rows[0];
  } finally {
    await client.end().catch(() => {});
  }
}

/** Real read-only preflight. Returns a bounded receipt; any mismatch throws before later steps. */
export async function runRealPreflight(target, deadline, expect) {
  const t = await loadTarget();
  return t.runNativePreflight(
    target,
    { exec: realExec(deadline), pgIdentity: (url) => realPgIdentity(url, t.POSTGRES_READ_ONLY_IDENTITY_SQL) },
    expect,
  );
}

/** Migration through the existing public runner, only after fresh identity verification. */
export async function runRealMigration(target, deadline) {
  const t = await loadTarget();
  await t.applyOwnedMigrations(target, {
    verifyIdentity: () => realPgIdentity(
      t.buildPostgresDatabaseUrl(target.manifest, target.credentials.postgresPassword),
      t.POSTGRES_READ_ONLY_IDENTITY_SQL,
    ),
    applyMigrations: async (env, folder) => {
      deadline.assertNotExpired();
      const { readDatabaseConfig } = await import('@offscreen/db');
      const { applyMigrations } = await import('@offscreen/db/migrate');
      await applyMigrations(readDatabaseConfig(env), folder);
    },
  });
}

// ------------------------------------------------------------------ worker (compiled case entry)

const EXECUTOR_ID_ENV = 'OFFSCREEN_LIBRARY_NATIVE_EXECUTOR_ID';
const EXIT = { guard: 10, worker: 11, directWorker: 12, hold: 13, moduleAbsent: 14, caseHold: 15, caseFail: 16 };
const MAX_WORKER_MESSAGE_BYTES = 256 * 1024;

function assertWorkerInvocation(sessionNonce) {
  const ok = process.env[WORKER_IPC_ENV] === '1' && typeof process.send === 'function'
    && process.env[SESSION_NONCE_ENV] === sessionNonce && sessionNonce.length > 0;
  if (!ok) {
    process.stderr.write('refuse direct worker without IPC parent and session nonce\n');
    process.exit(EXIT.directWorker);
  }
}

function journeyModulePresent() {
  return fs.existsSync(JOURNEY_MODULE);
}

async function loadJourney() {
  return import(pathToFileURL(JOURNEY_MODULE).href);
}

const journalPathOf = (manifestPath) => `${manifestPath}.journal.json`;
const receiptPathOf = (manifestPath) => `${manifestPath}.receipt.json`;

/** Digest of the separate journey manifest, recomputed from its own bytes (no trust in its digest field). */
export function verifiedJourneyManifestDigest(t, journeyManifestPath) {
  const m = t.readManifestFile(journeyManifestPath);
  const { manifestDigest, ...rest } = m;
  if (t.computeManifestDigest(rest) !== manifestDigest) {
    throw new t.NativeTargetError('digest-mismatch', 'journey manifest digest does not match its content');
  }
  return manifestDigest;
}

/** Real owned SQL session: explicit URL from the verified manifest, bounded timeouts, no discovery. */
async function openOwnedSql(t, target, label) {
  t.assertAuthorized(target);
  const { default: pg } = await import('pg');
  const client = new pg.Client({
    connectionString: t.buildPostgresDatabaseUrl(target.manifest, target.credentials.postgresPassword),
    connectionTimeoutMillis: t.NATIVE_DEADLINES.sqlPolicy.statementMs,
    statement_timeout: t.NATIVE_DEADLINES.sqlPolicy.policyMs,
    application_name: `lib-native-${String(label).slice(0, 40)}`,
  });
  await client.connect();
  return {
    query: async (text, values) => {
      const r = await client.query(text, values ? [...values] : undefined);
      return { rows: r.rows, rowCount: r.rowCount };
    },
    close: async () => { await client.end().catch(() => {}); },
  };
}

function freeDiskBytesOf(t, manifest, run) {
  return async () => {
    const r = realExec(run)('docker', t.buildDockerExecDfArgv(manifest.postgres.containerId, manifest.postgres.dataDir));
    if (r.status !== 0) return null;
    const line = r.stdout.trim().split('\n').pop() ?? '';
    const free = Number(line.trim().split(/\s+/)[3]);
    return Number.isSafeInteger(free) ? free : null;
  };
}

export class WorkerHostError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'WorkerHostError';
    this.code = code;
  }
}

// ---- namespace mapping (R12-02 B). Credentials live only in the returned descriptors, never in receipts.

/** Original descriptors: verified manifest scope + the credential of that same scope. Frozen. */
export function buildOriginalNamespaces(manifest, credentials) {
  const st = manifest.storage;
  return st.scopes.map((s) => {
    const c = credentials.storage.find((x) => x.scopeId === s.scopeId);
    if (c === undefined) throw new WorkerHostError('scope-credential-missing', 'an owned scope has no credential');
    const { scopeId: _scope, ...creds } = c;
    return Object.freeze({
      scopeId: s.scopeId, deploymentId: st.deploymentId, endpoint: s.endpoint, region: s.region, bucket: s.bucket,
      credentials: Object.freeze({ ...creds }),
    });
  });
}

/**
 * Swapped descriptors: the COMPLETE endpoint/region/bucket/credential set of two owned scopes is exchanged
 * while each keeps its asserted scopeId. Fewer than two owned scopes (or indistinguishable ones) refuse.
 * Originals are never mutated; any further scope is passed through unchanged.
 */
export function buildSwappedNamespaces(original) {
  if (!Array.isArray(original) || original.length < 2) throw new WorkerHostError('swap-requires-two-owned-scopes');
  const [a, b] = original;
  if (a.bucket === b.bucket && a.endpoint === b.endpoint) throw new WorkerHostError('swap-descriptors-indistinguishable');
  const take = (keep, from) => Object.freeze({
    scopeId: keep.scopeId, deploymentId: from.deploymentId, endpoint: from.endpoint, region: from.region, bucket: from.bucket,
    credentials: Object.freeze({ ...from.credentials }),
  });
  return [take(a, b), take(b, a), ...original.slice(2)];
}

/** Receipt-safe view: no credential value, only a fixed marker. */
export function describeNamespacesForReceipt(list) {
  return list.map((n) => ({ scopeId: n.scopeId, endpoint: n.endpoint, region: n.region, bucket: n.bucket, credentials: '[redacted]' }));
}

// ---- bounded host lifetime (R12-02 A / deadline)

/**
 * The worker never renews the allowance: it receives the supervisor's absolute epoch deadline (computed
 * from the supervisor's REMAINING allowance) and clips its own monotonic deadline to what is left.
 */
export function workerRunDeadline(env, nowEpochMs, runMs, mkDeadline = createMonotonicDeadline) {
  const raw = env[DEADLINE_EPOCH_ENV];
  if (typeof raw !== 'string' || !/^[0-9]{1,16}$/.test(raw)) throw new WorkerHostError('deadline-missing', 'supervisor deadline absent or malformed');
  const deadlineEpochMs = Number(raw);
  const remaining = deadlineEpochMs - nowEpochMs;
  if (!Number.isSafeInteger(deadlineEpochMs) || remaining <= 0) throw new WorkerHostError('deadline-expired', 'supervisor allowance is exhausted');
  if (remaining > runMs) throw new WorkerHostError('deadline-exceeds-allowance', 'supervisor deadline exceeds one run allowance');
  return { deadlineEpochMs, deadline: mkDeadline(remaining) };
}

/** Integer epoch deadline from the supervisor's remaining allowance (never a fresh 45 minutes). */
export const supervisorDeadlineEpochMs = (run, nowEpochMs) => Math.floor(nowEpochMs + run.remainingMs());

const settleClose = (fn, closeMs) => new Promise((resolve) => {
  let done = false;
  const finish = (status, error) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    resolve(error === undefined ? { status } : { status, error: String(error?.name ?? 'Error') });
  };
  const timer = setTimeout(() => finish('timeout'), closeMs);
  try {
    Promise.resolve(fn()).then(() => finish('closed'), (e) => finish('failed', e));
  } catch (e) {
    finish('failed', e);
  }
});

/**
 * Close sequence: EVERY retained composed service close is awaited (service.close(), which drains
 * in-flight work and closes only the owned transport) before the caller-owned database is closed. A
 * service that has no close, failed or timed out makes the shutdown incomplete (ok=false); a timed-out
 * service also prevents the database close. Outcomes carry statuses and error names only.
 */
export async function closeWorkerHost({ ledger, database, closeMs = 5000 }) {
  const retained = ledger === undefined ? [] : ledger.retained();
  const services = await Promise.all(retained.map(async ({ compositionId, composed }) => {
    const service = composed?.service;
    if (service === undefined || typeof service.close !== 'function') return { compositionId, status: 'missing-close' };
    return { compositionId, ...(await settleClose(() => service.close(), closeMs)) };
  }));
  const stuck = services.some((x) => x.status === 'timeout');
  let databaseOutcome = { status: 'not-attempted' };
  if (database !== undefined && !stuck) databaseOutcome = await settleClose(() => database.close(), closeMs);
  const ok = services.every((x) => x.status === 'closed') && (database === undefined || databaseOutcome.status === 'closed');
  return { ok, services, database: databaseOutcome };
}

// ---- fixture schema bootstrap (R12-02 C)

const fixtureTableNames = (schema) => schema.fixtureSchemaCreateStatements()
  .map((s) => /^\s*CREATE TABLE IF NOT EXISTS ([a-z_]+)/.exec(s)?.[1]).filter((x) => x !== undefined);

async function readAllocation(sql, expectedMaxBytes) {
  const r = await sql.query(
    `SELECT id, max_bytes::text AS max_bytes, used_bytes::text AS used_bytes, owner_reserved_count, opening_reserved_count,
            reference_reserved_count, operation_reserved_count, campaign_reserved_count FROM fixture_allocation ORDER BY id`,
  );
  if (r.rows.length !== 1) throw new WorkerHostError('fixture-allocation-not-singleton');
  const row = r.rows[0];
  if (Number(row.id) !== 1) throw new WorkerHostError('fixture-allocation-not-singleton');
  if (String(row.max_bytes) !== String(expectedMaxBytes)) throw new WorkerHostError('fixture-allocation-max-mismatch');
  return row;
}

/**
 * Fresh or verify-only fixture schema for one worker. `run` of a non-stress selection initializes inside ONE owned
 * transaction (full policy, rollback on any error) after proving that nothing fixture-related or Library
 * state exists; `resume` only verifies the exact existing singleton and never writes; stress touches nothing.
 */
export async function bootstrapFixtureSchema({ mode, phase, openSql, schema, policy, deadline, maxBytes, log = () => {} }) {
  if (mode === 'stress') return { action: 'none', reason: 'stress-has-no-fixture-schema' };
  if (phase !== 'run' && phase !== 'resume') throw new WorkerHostError('bootstrap-phase-invalid');
  const expectedMax = maxBytes ?? schema.FIXTURE_MAX_BYTES;
  const tables = fixtureTableNames(schema);
  if (tables.length === 0) throw new WorkerHostError('fixture-schema-definition-empty');
  const sql = await openSql('fixture-schema');
  try {
    const relations = await sql.query(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relname LIKE 'fixture\\_%' ESCAPE '\\' ORDER BY c.relname`,
    );
    const present = relations.rows.map((x) => String(x.name));
    if (phase === 'resume') {
      const missing = tables.filter((n) => !present.includes(n));
      if (missing.length > 0) throw new WorkerHostError('fixture-schema-incomplete');
      const row = await readAllocation(sql, expectedMax);
      const used = BigInt(String(row.used_bytes));
      if (used < schema.FIXTURE_SINGLETON_USED_BYTES || used > BigInt(expectedMax)) throw new WorkerHostError('fixture-allocation-used-invalid');
      log('schema-verified');
      return { action: 'verified', usedBytes: String(row.used_bytes), maxBytes: String(row.max_bytes) };
    }
    // fresh run: reject preexisting or partial setup (never adopt)
    if (present.length > 0) throw new WorkerHostError(present.includes('fixture_allocation') ? 'fixture-schema-preexisting' : 'fixture-schema-partial');
    const library = await sql.query(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') AND c.relname LIKE 'library\\_%' ESCAPE '\\' ORDER BY c.relname`,
    );
    if (library.rows.length === 0) throw new WorkerHostError('migrations-absent');
    for (const rel of library.rows) {
      const name = String(rel.name);
      if (!/^library_[a-z0-9_]+$/.test(name)) throw new WorkerHostError('library-relation-name-unexpected');
      const hit = await sql.query(`SELECT EXISTS (SELECT 1 FROM "${name}") AS present`);
      if (hit.rows[0]?.present === true) throw new WorkerHostError('library-state-preexisting');
    }
    const txPolicy = policy.nativeSchemaSetupPolicy();
    const stmts = policy.policyTransactionSql(txPolicy);
    const txDeadline = createMonotonicDeadline(Math.min(txPolicy.timeoutMs, deadline.remainingMs()));
    const guard = () => { deadline.assertNotExpired(); txDeadline.assertNotExpired(); };
    const executor = {
      query: async (text, values) => {
        guard();
        const r = await sql.query(text, values);
        return { rowCount: r.rowCount ?? r.rows.length };
      },
    };
    guard();
    await sql.query(stmts.begin);
    log('schema-begin');
    let row;
    try {
      for (const s of stmts.setLocal) await sql.query(s);
      await schema.setupFixtureSchema(executor, { maxBytes: expectedMax });
      log('schema-created');
      row = await readAllocation(sql, expectedMax);
      if (String(row.used_bytes) !== schema.FIXTURE_SINGLETON_USED_BYTES.toString()) throw new WorkerHostError('fixture-allocation-initial-mismatch');
      for (const k of ['owner', 'opening', 'reference', 'operation', 'campaign']) {
        if (Number(row[`${k}_reserved_count`]) !== 0) throw new WorkerHostError('fixture-allocation-initial-mismatch');
      }
      guard();
      await sql.query('COMMIT');
      log('schema-commit');
    } catch (error) {
      try { await sql.query('ROLLBACK'); log('schema-rollback'); } catch { throw new WorkerHostError('fixture-setup-rollback-failed'); }
      if (error instanceof WorkerHostError) throw error;
      throw new WorkerHostError('fixture-setup-failed', `fixture schema setup failed: ${String(error?.code ?? error?.name ?? 'error')}`);
    }
    return { action: 'initialized', usedBytes: String(row.used_bytes), maxBytes: String(row.max_bytes) };
  } finally {
    await sql.close();
  }
}

// ---- worker host assembly

/**
 * Journal/receipt/manifest binding checked before anything connects: the worker belongs to this exact
 * manifest, this exact selection, and one currently open phase of the journal.
 */
export function verifyWorkerBinding({ manifest, journal, receipt, selection, phase, checkpointRaw, t, executorId }) {
  if (journal.manifestDigest !== manifest.manifestDigest || journal.nonce !== manifest.nonce || journal.sourceSha !== manifest.sourceSha) {
    throw new WorkerHostError('journal-mismatch', 'journal does not belong to this manifest');
  }
  if (journal.holderUnknown) throw new WorkerHostError('holder-unknown');
  const last = journal.phases[journal.phases.length - 1];
  if (!last || last.phase !== phase || last.endedAt !== undefined) throw new WorkerHostError('journal-phase-mismatch', 'worker phase is not the open journal phase');
  const sel = receipt?.selection;
  if (!sel || sel.kind !== selection.kind || sel.id !== selection.id) throw new WorkerHostError('journal-selection-mismatch', 'receipt selection differs from the worker selection');
  if (selection.custody === 'stopped-holder' && phase === 'resume') {
    // The recovery worker refuses BEFORE any effect unless the exact retained checkpoint, an OBSERVED exit of its
    // executor and a fresh executor id are all present; the checkpoint it was handed must be the retained one.
    if (typeof checkpointRaw !== 'string' || checkpointRaw.length === 0) throw new WorkerHostError('checkpoint-missing');
    let delivered;
    try { delivered = JSON.parse(checkpointRaw); } catch { throw new WorkerHostError('checkpoint-malformed'); }
    const retained = t.assertResumeCheckpoint({ manifest, journal, receipt, selection, recoveryWorkerOpen: true });
    if (JSON.stringify(t.parseCheckpoint(delivered)) !== JSON.stringify(retained)) throw new WorkerHostError('checkpoint-mismatch', 'delivered checkpoint differs from the retained one');
    if (retained.executorId === executorId) throw new WorkerHostError('recovery-executor-not-fresh');
    return retained;
  }
  return undefined;
}

/**
 * Pure assembly with injected effects (the real ones are built in buildWorkerHost). Order:
 * binding -> authorization -> deadline -> [non-stress: current identity -> fresh schema | verify] -> database -> ledger+host.
 * Migrations belong to the supervisor and precede this worker; stress opens no schema, service or storage.
 */
export async function assembleWorkerHost(c) {
  const { mods, parsed, selection, manifest, journal, receipt, env, d } = c;
  const { t, j } = mods;
  const checkpoint = verifyWorkerBinding({
    manifest, journal, receipt, selection, phase: parsed.phase, t, executorId: env[EXECUTOR_ID_ENV], checkpointRaw: env[CHECKPOINT_ENV],
  });
  const target = t.authorizeTarget(manifest, parsed.phase, { hasJournal: true });
  d.log?.('authorized');
  const { deadline, deadlineEpochMs } = workerRunDeadline(env, d.nowEpochMs(), t.NATIVE_DEADLINES.runMs);
  const now = () => Math.round(performance.now());
  const common = { sourceSha: manifest.sourceSha, now };
  if (selection.mode === 'stress') {
    const planHost = {
      target,
      journeyManifestDigest: d.journeyManifestDigest(),
      openSession: (label) => d.openSql(target, label),
      freeDiskBytes: d.freeDiskBytes(deadline),
      now: () => performance.now(),
    };
    return { ...common, planHost, deadlineEpochMs, close: async () => ({ ok: true, services: [], database: { status: 'none' } }) };
  }
  t.verifyPostgresIdentity(manifest, await d.pgIdentity(target));
  d.log?.('identity');
  const bootstrap = await bootstrapFixtureSchema({
    mode: selection.mode, phase: parsed.phase, openSql: (label) => d.openSql(target, label), schema: mods.schema,
    policy: mods.policy, deadline, log: d.log,
  });
  const executorId = env[EXECUTOR_ID_ENV];
  if (typeof executorId !== 'string' || executorId.length === 0) throw new WorkerHostError('executor-id-missing');
  const original = buildOriginalNamespaces(manifest, target.credentials);
  const swapped = original.length >= 2 ? buildSwappedNamespaces(original) : [];
  const ledger = mods.obs.createOriginLedger({ scopeIds: manifest.storage.scopes.map((s) => s.scopeId) });
  const database = d.createDatabase(target);
  let host;
  try {
    host = j.createNativeJourneyHost({
      target,
      openSql: (label) => d.openSql(target, label),
      database,
      actor: j.seedUuid(manifest.nonce, 'actor', 'owner'),
      selectionId: selection.id,
      executor: { executorId, deadlineEpochMs, stoppedExecutors: journal.executors.map((e) => ({ executorId: e.executorId, exitReceiptId: e.exitReceiptId })) },
      namespaces: { original, swapped },
      originLedger: ledger,
    });
  } catch (error) {
    await closeWorkerHost({ ledger, database });
    throw error;
  }
  d.log?.('host');
  return {
    ...common, host, bootstrap, deadlineEpochMs, executorId, ...(checkpoint ? { checkpoint } : {}),
    namespaces: { original: describeNamespacesForReceipt(original), swapped: describeNamespacesForReceipt(swapped) },
    close: () => closeWorkerHost({ ledger, database }),
  };
}

/** Real effects for assembleWorkerHost. Source-only: never exercised offline. */
async function buildWorkerHost(parsed, t, j, selection) {
  const toUrl = (m) => pathToFileURL(m).href;
  const [schema, policy, obs] = await Promise.all([import(toUrl(SCHEMA_MODULE)), import(toUrl(POLICY_MODULE)), import(toUrl(OBSERVATIONS_MODULE))]);
  const realDb = selection.mode === 'stress' ? undefined : await import('@offscreen/db');
  const manifest = t.readManifestFile(parsed.manifest);
  const journal = t.parseJournalJson(fs.readFileSync(journalPathOf(parsed.manifest), 'utf8'));
  let receipt;
  try { receipt = JSON.parse(fs.readFileSync(receiptPathOf(parsed.manifest), 'utf8')); } catch { receipt = undefined; }
  return assembleWorkerHost({
    mods: { t, j, schema, policy, obs }, parsed, selection, manifest, journal, receipt, env: process.env,
    d: {
      nowEpochMs: () => Date.now(),
      openSql: (target, label) => openOwnedSql(t, target, label),
      pgIdentity: (target) => realPgIdentity(t.buildPostgresDatabaseUrl(manifest, target.credentials.postgresPassword), t.POSTGRES_READ_ONLY_IDENTITY_SQL),
      journeyManifestDigest: () => verifiedJourneyManifestDigest(t, parsed.journeyManifest),
      freeDiskBytes: (deadline) => freeDiskBytesOf(t, manifest, deadline),
      createDatabase: (target) => {
        const { createDatabase, readDatabaseConfig } = realDb;
        return createDatabase(readDatabaseConfig(t.buildNativeDatabaseEnv(t.buildPostgresDatabaseUrl(manifest, target.credentials.postgresPassword), 'runtime')), () => {});
      },
    },
  });
}

async function runWorker(parsed) {
  assertWorkerInvocation(parsed.sessionNonce);
  if (!journeyModulePresent()) {
    process.stderr.write('worker-case-module-absent: no native cases are compiled\n');
    process.exit(EXIT.moduleAbsent);
  }
  const t = await loadTarget();
  const j = await loadJourney();
  const selection = j.resolveNativeSelection({ case: parsed.case, group: parsed.group });
  let ctx;
  try {
    ctx = await buildWorkerHost(parsed, t, j, selection);
  } catch (error) {
    process.stderr.write(`${error?.code ?? 'worker-host-failed'}: ${error?.message ?? 'failed'}\n`);
    process.exit(EXIT.worker);
  }
  let failure;
  try {
    await j.runNativeWorker({
      phase: parsed.phase, selection, sourceSha: ctx.sourceSha, now: ctx.now,
      send: (m) => process.send(m),
      sessionNonce: parsed.sessionNonce,
      ...(ctx.executorId ? { executorId: ctx.executorId } : {}), ...(ctx.checkpoint ? { checkpoint: ctx.checkpoint } : {}),
      ...(ctx.host ? { host: ctx.host } : {}), ...(ctx.planHost ? { planHost: ctx.planHost } : {}),
    });
  } catch (error) {
    failure = error;
  }
  const closed = await ctx.close();
  process.send({ type: 'worker-close', outcome: closed });
  if (failure !== undefined) {
    process.stderr.write(`${failure?.code ?? 'worker-failed'}: ${failure?.message ?? 'failed'}\n`);
    process.exit(EXIT.worker);
  }
  if (!closed.ok) {
    process.stderr.write('worker-close-incomplete: services or database did not close\n');
    process.exit(EXIT.hold);
  }
  process.exit(0);
}

// ------------------------------------------------------------------ supervisor

function emit(stream, text) {
  stream.write(`${text}\n`);
}

const argvLine = (command, argv) => [command, ...argv].join(' ');

/**
 * Owned restart orchestration (CONSTRUCTION 5.1). Reads and verifies the Deployment, patches only the
 * template annotation with UID/resourceVersion `test` operations (buildRestartPatch), then waits for
 * the rollout. Old forward/worker are already stopped; the new pod/PVC/PV/service identity is verified
 * by the caller's `restarted` preflight before any new forward. Idempotent on resume: an annotation
 * already carrying this nonce skips only the patch.
 */
export function orchestrateRestart(t, manifest, exec, phase) {
  const st = manifest.storage;
  const commands = [];
  const run = (command, argv) => {
    commands.push(argvLine(command, argv));
    const r = exec(command, argv);
    if (r.status !== 0 || r.error) throw new t.NativeTargetError('exec-failed', `${command} ${argv.includes('patch') ? 'patch' : argv.includes('rollout') ? 'rollout' : 'get'} failed`);
    return r;
  };
  let deployment;
  try { deployment = JSON.parse(run('kubectl', t.buildKubectlGetNamespacedArgv(st.context, st.namespace, 'deployment', st.deploymentName)).stdout); } catch (error) {
    if (error instanceof t.NativeTargetError) throw error;
    throw new t.NativeTargetError('exec-failed', 'deployment output not JSON');
  }
  t.verifyKubeDeployment(manifest, deployment);
  const marker = deployment?.spec?.template?.metadata?.annotations?.['offscreen.library-proof/restart'];
  const alreadyPatched = typeof marker === 'string' && marker.startsWith(`${manifest.nonce}-`);
  let patched = false;
  if (!alreadyPatched) {
    const { argv } = t.buildRestartPatch(manifest, deployment, phase);
    run('kubectl', argv);
    patched = true;
  }
  run('kubectl', t.buildKubectlRolloutStatusArgv(st.context, st.namespace, st.deploymentName));
  return { commands, patched };
}

/** Pure exit-code mapping for the final selection status. */
export const exitCodeForStatus = (status) => (status === 'PASS' ? 0 : status === 'HOLD' ? EXIT.caseHold : EXIT.caseFail);

function acceptMessages(messages) {
  return messages.filter((m) => m && typeof m === 'object' && JSON.stringify(m).length <= MAX_WORKER_MESSAGE_BYTES);
}

/**
 * Supervisor core with injected dependencies (the real ones are built in runSupervisor). Strict
 * order for one invocation: [restart if pending] -> preflight -> migrate (run) -> journal -> bounded
 * owned forward -> supervised worker -> exit receipt -> (journey: restart -> restarted preflight ->
 * new forward -> second worker). Cleanup is not here and never will be.
 */
export async function executeSelection(c) {
  const { t, j, target, selection, phase, journalPath, receiptPath, deps } = c;
  const manifest = target.manifest;
  const targetIds = { nonce: manifest.nonce, manifestDigest: manifest.manifestDigest, authorizationId: manifest.authorizationId };
  let journal = c.journal ?? t.newJournal(manifest);
  const commands = [];
  const timings = [];
  const mark = (step) => timings.push({ step, atMs: deps.now() });
  const saveJournal = () => t.writeJournalAtomic(journalPath, journal);
  const startedAt = deps.now();
  const st = manifest.storage;
  const forwardArgv = t.buildKubectlPortForwardArgv(st.context, st.namespace, st.serviceName, st.localPort, st.servicePort);
  const result = { phase, selection: { kind: selection.kind, id: selection.id }, sourceSha: manifest.sourceSha, targetIds, commands, timings, workers: [] };

  // Stress is SQL-only: the storage forward is never opened (nor stopped, nor receipted) for it.
  const needsForward = selection.mode !== 'stress';
  const startForward = async () => {
    if (!needsForward) return { stop: () => {} };
    commands.push(argvLine('kubectl', forwardArgv));
    const f = await deps.startForward();
    mark('forward-started');
    return f;
  };
  const runOneWorker = async (workerPhase, extra = {}) => {
    const executorId = deps.newId();
    // A recovery worker must be a NEW executor; refused before the journal phase opens or anything starts.
    if (extra.notExecutorId !== undefined && extra.notExecutorId === executorId) return { refused: 'recovery-executor-not-fresh', holdUnknown: false, messages: [] };
    const remainingMsAtLaunch = typeof deps.remainingMs === 'function' ? deps.remainingMs() : null;
    journal = { ...journal, phases: [...journal.phases, { phase: workerPhase, startedAt: new Date().toISOString() }] };
    saveJournal();
    commands.push(`node test/native-runner.mjs --worker --phase ${workerPhase} ${selection.kind === 'group' ? '--group' : '--case'} ${selection.id}`);
    const forward = needsForward ? await startForward() : null;
    let out;
    let forwardStopped;
    try {
      out = await deps.runWorker(workerPhase, executorId, extra.checkpoint === undefined ? {} : { checkpoint: extra.checkpoint });
    } finally {
      // The owned forward must be OBSERVED gone before anything else binds the same port.
      if (forward) forwardStopped = await forward.stop();
    }
    const forwardHold = forwardStopped !== undefined && forwardStopped !== null && forwardStopped.exited === false;
    mark(`worker-${workerPhase}-ended`);
    if (!out.result.exited) {
      journal = { ...journal, holderUnknown: true };
      saveJournal();
      return { holdUnknown: true, messages: [], out };
    }
    const exitReceipt = t.makeExitReceipt(manifest, journal, {
      executorId, exitReceiptId: deps.newId(), phase: workerPhase, exitCode: out.result.exitCode ?? null, signal: out.result.signal ?? null,
    });
    const phases = journal.phases.map((p, i) => (i === journal.phases.length - 1
      ? { ...p, endedAt: new Date().toISOString(), outcome: out.result.ok ? 'worker-exit-0' : out.result.reason } : p));
    journal = { ...journal, phases, executors: [...journal.executors, exitReceipt] };
    saveJournal();
    const closeMsg = out.messages.find((m) => m && m.type === 'worker-close');
    result.workers.push({ exitReceipt, ok: out.result.ok, reason: out.result.reason, uncertainRemote: out.result.uncertainRemote, close: closeMsg?.outcome ?? null, phase: workerPhase, remainingMsAtLaunch });
    // Worker exit EXIT.hold with an ok:false worker-close outcome is an incomplete shutdown: HOLD, not FAIL.
    const closeHold = out.result.exitCode === EXIT.hold && closeMsg?.outcome?.ok === false;
    // Exit 13 with no close evidence at all: the shutdown is unproven, HOLD unless a discriminator already established FAIL.
    const closeMissing = out.result.exitCode === EXIT.hold && closeMsg === undefined;
    return {
      holdUnknown: false, forwardHold, executorId, messages: acceptMessages(out.messages), out, exitReceipt, closeHold, closeMissing,
      closeOk: closeMsg?.outcome?.ok === true,
    };
  };
  const forwardHoldResult = () => ({ exitCode: EXIT.hold, output: { ...result, status: 'HOLD', reason: 'forward-exit-not-observed' } });
  const doRestart = async (labelPhase) => {
    journal = { ...journal, pendingRestart: true };
    saveJournal();
    const startedAtMs = deps.now();
    const r = await deps.restart(labelPhase);
    mark('restart-rolled-out');
    commands.push(...r.commands);
    const pre = await deps.preflight({ mode: 'restarted', previousPodUid: manifest.storage.podUid });
    mark('restart-preflight');
    journal = { ...journal, pendingRestart: false };
    saveJournal();
    return {
      stepId: 'restart', status: 'PASS', reason: 'all-discriminators-observed', sourceSha: manifest.sourceSha, targetIds,
      commands: r.commands, startedAtMs, endedAtMs: deps.now(), sqlCounts: {}, originCounts: {}, negativeResults: {},
      resourceObservations: { oldPodUid: manifest.storage.podUid, newPodUid: pre.pod.podUid, patched: r.patched },
    };
  };
  const finalize = (status, reason, extra) => {
    const out = { ...result, ...extra, status, reason, startedAtMs: startedAt, endedAtMs: deps.now() };
    t.writeJournalAtomic(receiptPath, out);
    return { exitCode: exitCodeForStatus(status), output: out };
  };

  /**
   * Stopped-holder custody (R12-04 a): first worker -> CHECKPOINT -> observed exit receipt (journal) -> ONLY THEN a
   * fresh worker (new executorId, same allocation, remaining deadline). Any unobserved exit, missing/forged/duplicate/
   * mismatched checkpoint, unobserved forward stop or exhausted deadline HOLDs and launches no further worker.
   */
  async function runStoppedHolder() {
    const holdNow = (reason, extra = {}) => ({ exitCode: EXIT.hold, output: { ...result, ...extra, status: 'HOLD', reason } });
    let checkpoint;
    if (phase === 'resume') {
      try {
        checkpoint = t.assertResumeCheckpoint({ manifest, journal, receipt: c.prior, selection });
      } catch (error) {
        if (error instanceof t.NativeTargetError) return holdNow(error.code);
        throw error;
      }
      await deps.preflight({ mode: 'manifest' });
      mark('preflight');
    } else {
      await deps.preflight({ mode: 'manifest' });
      mark('preflight');
      await deps.migrate();
      mark('migrate');
      const first = await runOneWorker('run');
      if (first.holdUnknown) return holdNow('worker-exit-not-observed');
      if (first.forwardHold) return holdNow('forward-exit-not-observed');
      const rcpt = first.messages.find((m) => m.type === 'selection-receipt');
      if (first.closeHold || first.closeMissing || !first.closeOk) return finalize('HOLD', first.closeHold ? 'worker-close-incomplete' : 'worker-close-evidence-missing', {});
      if (!first.out.result.ok) return finalize('FAIL', `worker-${first.out.result.reason}`, {});
      const cps = first.messages.filter((m) => m.type === 'checkpoint');
      if (cps.length === 0) return finalize('HOLD', rcpt?.receipt?.reason ? `checkpoint-missing:${rcpt.receipt.reason}` : 'checkpoint-missing', { receipt: rcpt?.receipt ?? null });
      if (cps.length > 1) return finalize('HOLD', 'checkpoint-duplicate', {});
      if (rcpt) return finalize('HOLD', 'first-worker-not-stopped', { receipt: rcpt.receipt });
      const [cp] = cps;
      // IPC identity: the message must carry THIS worker's session nonce and executor id (supervisor-known, never worker-chosen).
      if (typeof first.out.sessionNonce !== 'string' || cp.nonce !== first.out.sessionNonce || cp.executorId !== first.executorId) return finalize('HOLD', 'checkpoint-forged', {});
      try {
        checkpoint = t.parseCheckpoint(cp.checkpoint);
      } catch (error) {
        return finalize('HOLD', `checkpoint-invalid:${error?.code ?? 'malformed'}`, {});
      }
      if (checkpoint.selection.kind !== selection.kind || checkpoint.selection.id !== selection.id || checkpoint.executorId !== first.executorId) {
        return finalize('HOLD', 'checkpoint-mismatch', {});
      }
      // The stopped-executor receipt is the one the supervisor recorded from the OBSERVED exit of this executor.
      if (!first.exitReceipt || first.exitReceipt.executorId !== checkpoint.executorId || !journal.executors.some((e) => e.executorId === checkpoint.executorId)) {
        return finalize('HOLD', 'checkpoint-exit-unobserved', {});
      }
      t.writeJournalAtomic(receiptPath, { format: 'library.native-receipt.v1', selection: result.selection, status: 'HOLD', reason: 'checkpoint-recorded', checkpoint });
      mark('checkpoint-recorded');
    }
    // The ONE overall deadline is never renewed: an exhausted remainder launches nothing.
    if (typeof deps.remainingMs === 'function' && !(deps.remainingMs() > 0)) return holdNow('deadline-exhausted', { checkpoint });
    const second = await runOneWorker('resume', { checkpoint, notExecutorId: checkpoint.executorId });
    if (second.refused) return holdNow(second.refused, { checkpoint });
    if (second.holdUnknown) return holdNow('worker-exit-not-observed', { checkpoint });
    if (second.forwardHold) return holdNow('forward-exit-not-observed', { checkpoint });
    const msg = second.messages.find((m) => m.type === 'selection-receipt');
    const keep = { checkpoint, receipt: msg?.receipt ?? null };
    if (second.closeHold) return finalize(msg?.receipt?.status === 'FAIL' ? 'FAIL' : 'HOLD', 'worker-close-incomplete', keep);
    if (second.closeMissing) return finalize(msg?.receipt?.status === 'FAIL' ? 'FAIL' : 'HOLD', 'worker-close-evidence-missing', keep);
    if (!second.out.result.ok) return finalize('FAIL', `worker-${second.out.result.reason}`, keep);
    if (!msg) return finalize('HOLD', 'worker-no-receipt', { checkpoint });
    return finalize(msg.receipt.status, `selection-${msg.receipt.status.toLowerCase()}`, keep);
  }

  if (selection.mode === 'journey') {
    const prior = c.prior ?? {};
    let parts = [...(prior.preRestartSteps ?? [])];
    let restartReceipt = prior.restartStep;
    const persist = (reason) => t.writeJournalAtomic(receiptPath, {
      format: 'library.native-receipt.v1', selection: result.selection, status: 'HOLD', reason, preRestartSteps: parts, restartStep: restartReceipt ?? null,
    });
    const ctxOf = () => ({ sourceSha: manifest.sourceSha, targetIds, nowMs: deps.now() });
    if (phase === 'resume' && journal.pendingRestart) {
      restartReceipt = await doRestart('resume');
      persist('restart-complete');
    } else if (phase === 'resume') {
      if (!restartReceipt || parts.length === 0) return finalize('HOLD', 'resume-without-completed-restart', { journey: j.assembleJourney(parts, ctxOf()) });
      await deps.preflight({ mode: 'restarted', previousPodUid: manifest.storage.podUid });
      mark('preflight');
    } else {
      await deps.preflight({ mode: 'manifest' });
      mark('preflight');
      await deps.migrate();
      mark('migrate');
      const first = await runOneWorker('run');
      if (first.holdUnknown) return { exitCode: EXIT.hold, output: { ...result, status: 'HOLD', reason: 'worker-exit-not-observed' } };
      if (first.forwardHold) return forwardHoldResult();
      const seg = first.messages.find((m) => m.type === 'journey-segment' && m.segment === 'pre-restart');
      if (first.closeHold) return finalize('HOLD', 'worker-close-incomplete', { journey: j.assembleJourney(seg ? [...seg.steps] : [], ctxOf()) });
      if (first.closeMissing && !(seg && seg.steps.some((p) => p.status === 'FAIL'))) return finalize('HOLD', 'worker-close-evidence-missing', { journey: j.assembleJourney(seg ? [...seg.steps] : [], ctxOf()) });
      if (!first.out.result.ok || !seg) {
        return finalize('FAIL', first.out.result.ok ? 'worker-no-segment-receipt' : `worker-${first.out.result.reason}`, { journey: j.assembleJourney([], ctxOf()) });
      }
      parts = [...seg.steps];
      if (!seg.restartRequired) {
        // A held/failed pre-restart step never triggers a retained restart; later steps are HOLD not-run.
        return finalize(parts.some((p) => p.status === 'FAIL') ? 'FAIL' : 'HOLD', 'pre-restart-not-pass', { journey: j.assembleJourney(parts, ctxOf()) });
      }
      persist('restart-pending');
      restartReceipt = await doRestart('run');
      persist('restart-complete');
    }
    const second = await runOneWorker('resume');
    if (second.holdUnknown) return { exitCode: EXIT.hold, output: { ...result, status: 'HOLD', reason: 'worker-exit-not-observed' } };
    if (second.forwardHold) return forwardHoldResult();
    const post = second.messages.find((m) => m.type === 'journey-segment' && m.segment === 'post-restart');
    const journey = j.assembleJourney([...parts, restartReceipt, ...(post ? post.steps : [])], ctxOf());
    const bad = journey.steps.some((s) => s.status === 'FAIL') || (!second.out.result.ok && !second.closeHold && !second.closeMissing);
    if (second.closeMissing && !bad) return finalize('HOLD', 'worker-close-evidence-missing', { journey });
    if (second.closeHold && !bad) return finalize('HOLD', 'worker-close-incomplete', { journey });
    return finalize(journey.status === 'PASS' && !bad ? 'PASS' : bad ? 'FAIL' : 'HOLD', journey.status === 'PASS' ? 'journey-complete' : 'journey-not-pass', { journey });
  }

  if (selection.custody === 'stopped-holder') return runStoppedHolder();

  // registry cases / stress: one worker, no retained restart, no resume replay
  await deps.preflight({ mode: 'manifest' });
  mark('preflight');
  if (phase === 'run') { await deps.migrate(); mark('migrate'); }
  const one = await runOneWorker('run');
  if (one.holdUnknown) return { exitCode: EXIT.hold, output: { ...result, status: 'HOLD', reason: 'worker-exit-not-observed' } };
  if (one.forwardHold) return forwardHoldResult();
  const msg = one.messages.find((m) => m.type === 'selection-receipt');
  if (one.closeHold) return finalize(msg?.receipt?.status === 'FAIL' ? 'FAIL' : 'HOLD', 'worker-close-incomplete', { receipt: msg?.receipt ?? null });
  if (one.closeMissing) return finalize(msg?.receipt?.status === 'FAIL' ? 'FAIL' : 'HOLD', 'worker-close-evidence-missing', { receipt: msg?.receipt ?? null });
  if (!one.out.result.ok) return finalize('FAIL', `worker-${one.out.result.reason}`, { receipt: msg?.receipt ?? null });
  if (!msg) return finalize('HOLD', 'worker-no-receipt', {});
  return finalize(msg.receipt.status, `selection-${msg.receipt.status.toLowerCase()}`, { receipt: msg.receipt });
}

async function runSupervisor(parsed) {
  const t = await loadTarget();
  const run = createMonotonicDeadline(t.NATIVE_DEADLINES.runMs);
  const phase = parsed.phase;
  const journalPath = journalPathOf(parsed.manifest);
  const receiptPath = receiptPathOf(parsed.manifest);
  let selection;
  let j = null;
  if (phase !== 'preflight') {
    // Selection is resolved before any guard read, connection or subprocess.
    if (!journeyModulePresent()) {
      emit(process.stderr, 'worker-case-module-absent: run/resume have no compiled native cases; nothing was started');
      process.exit(EXIT.moduleAbsent);
    }
    j = await loadJourney();
    try {
      selection = j.resolveNativeSelection({ case: parsed.case, group: parsed.group });
    } catch (error) {
      emit(process.stderr, `${error?.code ?? 'selection-refused'}: nothing was started\n${USAGE}`);
      process.exit(2);
    }
  }
  let target;
  let journal = null;
  let prior;
  try {
    const manifest = t.readManifestFile(parsed.manifest);
    if (phase === 'run' && fs.existsSync(journalPath)) {
      throw new t.NativeTargetError('run-already-allocated', 'a journal exists for this manifest; allocation is never reset or reused');
    }
    if (phase === 'resume') {
      try {
        journal = t.parseJournalJson(fs.readFileSync(journalPath, 'utf8'));
      } catch (error) {
        if (error instanceof t.NativeTargetError) throw error;
        throw new t.NativeTargetError('resume-without-journal', 'resume requires the original readable journal');
      }
      t.assertJournalMatchesManifest(manifest, journal);
      let original;
      try { prior = JSON.parse(fs.readFileSync(receiptPath, 'utf8')); original = prior.selection; } catch { original = undefined; }
      if (!original || original.kind !== selection.kind || original.id !== selection.id) {
        throw new t.NativeTargetError('selection-mismatch', 'resume requires the original receipt and the same selection');
      }
      if (selection.mode === 'journey') {
        // journey resume path unchanged
      } else if (selection.custody === 'stopped-holder') {
        // only the exact retained checkpoint, observed exit receipt and selection resume; refused before any effect
        t.assertResumeCheckpoint({ manifest, journal, receipt: prior, selection });
      } else {
        throw new t.NativeTargetError('resume-unsupported-selection', 'only the journey and a recorded stopped-holder checkpoint resume; other budgets are never replayed');
      }
    }
    target = t.authorizeTarget(manifest, phase, { hasJournal: journal !== null, pendingRestart: Boolean(journal?.pendingRestart) });
    if (phase !== 'preflight' && selection.mode === 'stress') verifiedJourneyManifestDigest(t, parsed.journeyManifest);
  } catch (error) {
    emit(process.stderr, `${error?.code ?? 'guard-refused'}: ${error?.message ?? 'refused'}`);
    process.exit(EXIT.guard);
  }

  if (phase === 'preflight') {
    let receipt;
    try {
      receipt = await runRealPreflight(target, run, { mode: 'manifest' });
    } catch (error) {
      emit(process.stderr, `${error?.code ?? 'preflight-failed'}: ${error?.message ?? 'refused'}`);
      process.exit(EXIT.guard);
    }
    emit(process.stdout, JSON.stringify({ phase, outcome: 'preflight-verified', ...receipt }));
    process.exit(0);
  }

  const st = target.manifest.storage;
  const workerArgs = (workerPhase, nonce) => [
    RUNNER_SCRIPT, '--worker', '--manifest', parsed.manifest, '--phase', workerPhase, '--session-nonce', nonce,
    ...(parsed.case !== undefined ? ['--case', parsed.case] : ['--group', parsed.group]),
    ...(parsed.journeyManifest !== undefined ? ['--journey-manifest', parsed.journeyManifest] : []),
  ];
  const deps = {
    now: () => Math.round(performance.now()),
    remainingMs: () => Math.floor(run.remainingMs()),
    newId: () => randomUUID(),
    preflight: (expect) => runRealPreflight(target, run, expect),
    migrate: () => runRealMigration(target, run),
    startForward: () => startOwnedPortForward({
      command: 'kubectl',
      argv: t.buildKubectlPortForwardArgv(st.context, st.namespace, st.serviceName, st.localPort, st.servicePort),
      localPort: st.localPort, servicePort: st.servicePort, readyMs: t.NATIVE_DEADLINES.portForwardReadyMs,
    }),
    restart: async (labelPhase) => orchestrateRestart(t, target.manifest, realExec(run), labelPhase),
    runWorker: async (workerPhase, executorId, extra = {}) => {
      const nonce = randomUUID();
      const messages = [];
      const result = await runOwnedChildToExit(
        nodeSpawn, process.execPath, workerArgs(workerPhase, nonce),
        {
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
          env: { ...process.env, [WORKER_IPC_ENV]: '1', [SESSION_NONCE_ENV]: nonce, [EXECUTOR_ID_ENV]: executorId, [DEADLINE_EPOCH_ENV]: String(supervisorDeadlineEpochMs(run, Date.now())), ...(extra.checkpoint ? { [CHECKPOINT_ENV]: JSON.stringify(extra.checkpoint) } : {}) },
        },
        run, SIGKILL_AFTER_MS_EXPORT, (child) => child.on('message', (m) => messages.push(m)),
      );
      return { result, messages, sessionNonce: nonce };
    },
  };
  try {
    if (phase === 'run') {
      // Selection is bound to the manifest before allocation; resume must present the same selection.
      t.writeJournalAtomic(receiptPath, { format: 'library.native-receipt.v1', selection: { kind: selection.kind, id: selection.id }, status: 'HOLD', reason: 'started' });
    }
    const { exitCode, output } = await executeSelection({ t, j, target, selection, phase, journal, journalPath, receiptPath, deps, prior });
    emit(process.stdout, JSON.stringify({ phase, selection: output.selection, status: output.status, reason: output.reason, receiptPath }));
    process.exit(exitCode);
  } catch (error) {
    emit(process.stderr, `${error?.code ?? 'run-failed'}: ${error?.message ?? 'failed'}`);
    process.exit(EXIT.hold);
  }
}

export async function main(argv) {
  let parsed;
  try {
    parsed = parseRunnerArgv(argv);
  } catch (error) {
    emit(process.stderr, `${error.message}\n${USAGE}`);
    process.exit(2);
  }
  if (parsed.help) {
    emit(process.stdout, USAGE);
    process.exit(0);
  }
  if (parsed.worker) {
    await runWorker(parsed);
    return;
  }
  await runSupervisor(parsed);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main(process.argv.slice(2)).catch((error) => {
    emit(process.stderr, `${error?.code ?? 'runner-failed'}: ${error?.message ?? 'failed'}`);
    process.exit(1);
  });
}
