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
const RUNNER_SCRIPT = __filename;

const WORKER_IPC_ENV = 'OFFSCREEN_LIBRARY_NATIVE_IPC';
const SESSION_NONCE_ENV = 'OFFSCREEN_LIBRARY_NATIVE_SESSION_NONCE';

export const RUN_DEADLINE_MS_EXPORT = 45 * 60 * 1000;
export const BARRIER_DEADLINE_MS_EXPORT = 15_000;
export const SIGKILL_AFTER_MS_EXPORT = 5_000;
const ALLOWED_COMMANDS = new Set(['git', 'docker', 'kubectl']);

export const USAGE = [
  'usage: node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase preflight|run|resume',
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
    return out;
  }
  if (out.sessionNonce) throw new RunnerUsageError('--session-nonce is worker-only');
  if (!out.manifest || !path.isAbsolute(out.manifest)) throw new RunnerUsageError('manifest must be an absolute path');
  if (!out.phase) throw new RunnerUsageError('phase is required');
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
export function runOwnedChildToExit(spawn, command, argv, options, deadline, killAfterMs = SIGKILL_AFTER_MS_EXPORT) {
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
export function startOwnedPortForward({ spawn = nodeSpawn, command, argv, localPort, servicePort, readyMs = 15_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...argv], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const ready = `Forwarding from 127.0.0.1:${localPort} -> ${servicePort}`;
    let buffer = '';
    let settled = false;
    let timer;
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
        resolve({ child, stop: () => child.kill('SIGTERM') });
      }
    });
    child.stderr.on('data', (chunk) => {
      if (/address already in use|unable to listen|error/i.test(chunk.toString('utf8'))) fail('port-forward-conflict');
    });
    child.on('error', () => fail('port-forward-spawn-error'));
    child.on('exit', () => fail('port-forward-exited'));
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

function assertWorkerInvocation(sessionNonce) {
  const ok = process.env[WORKER_IPC_ENV] === '1' && typeof process.send === 'function'
    && process.env[SESSION_NONCE_ENV] === sessionNonce && sessionNonce.length > 0;
  if (!ok) {
    process.stderr.write('refuse direct worker without IPC parent and session nonce\n');
    process.exit(12);
  }
}

function journeyModulePresent() {
  return fs.existsSync(JOURNEY_MODULE);
}

async function runWorker(parsed) {
  assertWorkerInvocation(parsed.sessionNonce);
  if (!journeyModulePresent()) {
    process.stderr.write('worker-case-module-absent: no native cases are compiled\n');
    process.exit(14);
  }
  const journey = await import(pathToFileURL(JOURNEY_MODULE).href);
  await journey.runNativeWorker({ phase: parsed.phase, send: (m) => process.send(m) });
  process.exit(0);
}

function emit(stream, text) {
  stream.write(`${text}\n`);
}

async function runSupervisor(parsed) {
  const t = await loadTarget();
  const run = createMonotonicDeadline(t.NATIVE_DEADLINES.runMs);
  const phase = parsed.phase;
  const journalPath = `${parsed.manifest}.journal.json`;
  let target;
  let journal = null;
  try {
    const manifest = t.readManifestFile(parsed.manifest);
    if (phase === 'resume') {
      try {
        journal = t.parseJournalJson(fs.readFileSync(journalPath, 'utf8'));
      } catch (error) {
        if (error instanceof t.NativeTargetError) throw error;
        throw new t.NativeTargetError('resume-without-journal', 'resume requires the original readable journal');
      }
      t.assertJournalMatchesManifest(manifest, journal);
    }
    target = t.authorizeTarget(manifest, phase, {
      hasJournal: journal !== null,
      pendingRestart: Boolean(journal?.pendingRestart),
    });
  } catch (error) {
    emit(process.stderr, `${error?.code ?? 'guard-refused'}: ${error?.message ?? 'refused'}`);
    process.exit(10);
  }

  // run/resume need compiled worker cases; refuse before any subprocess or connection otherwise.
  if (phase !== 'preflight' && !journeyModulePresent()) {
    emit(process.stderr, 'worker-case-module-absent: run/resume have no compiled native cases; nothing was started');
    process.exit(14);
  }

  let receipt;
  try {
    receipt = await runRealPreflight(target, run, { mode: 'manifest' });
  } catch (error) {
    emit(process.stderr, `${error?.code ?? 'preflight-failed'}: ${error?.message ?? 'refused'}`);
    process.exit(10);
  }
  if (phase === 'preflight') {
    emit(process.stdout, JSON.stringify({ phase, outcome: 'preflight-verified', ...receipt }));
    process.exit(0);
  }

  journal = journal ?? t.newJournal(target.manifest);
  try {
    if (phase === 'run') await runRealMigration(target, run);
    journal = { ...journal, phases: [...journal.phases, { phase, startedAt: new Date().toISOString() }] };
    t.writeJournalAtomic(journalPath, journal);

    const st = target.manifest.storage;
    const forward = await startOwnedPortForward({
      command: 'kubectl',
      argv: t.buildKubectlPortForwardArgv(st.context, st.namespace, st.serviceName, st.localPort, st.servicePort),
      localPort: st.localPort,
      servicePort: st.servicePort,
      readyMs: t.NATIVE_DEADLINES.portForwardReadyMs,
    });
    const sessionNonce = randomUUID();
    const executorId = randomUUID();
    let result;
    try {
      result = await runOwnedChildToExit(
        nodeSpawn, process.execPath,
        [RUNNER_SCRIPT, '--worker', '--phase', phase, '--session-nonce', sessionNonce],
        { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, [WORKER_IPC_ENV]: '1', [SESSION_NONCE_ENV]: sessionNonce } },
        run,
      );
    } finally {
      forward.stop();
    }
    if (!result.exited) {
      journal = { ...journal, holderUnknown: true };
      t.writeJournalAtomic(journalPath, journal);
      emit(process.stderr, 'hold: worker exit not observed; holder unknown');
      process.exit(13);
    }
    const exitReceipt = t.makeExitReceipt(target.manifest, journal, {
      executorId, exitReceiptId: randomUUID(), phase, exitCode: result.exitCode ?? null, signal: result.signal ?? null,
    });
    const phases = journal.phases.map((p, i) => (i === journal.phases.length - 1
      ? { ...p, endedAt: new Date().toISOString(), outcome: result.ok ? 'worker-exit-0' : result.reason } : p));
    journal = { ...journal, phases, executors: [...journal.executors, exitReceipt] };
    t.writeJournalAtomic(journalPath, journal);
    emit(process.stdout, JSON.stringify({
      phase, outcome: result.ok ? 'worker-exited-0' : `hold-${result.reason}`, exitReceipt, uncertainRemote: result.uncertainRemote,
    }));
    process.exit(result.ok ? 0 : 11);
  } catch (error) {
    emit(process.stderr, `${error?.code ?? 'run-failed'}: ${error?.message ?? 'failed'}`);
    process.exit(13);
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
