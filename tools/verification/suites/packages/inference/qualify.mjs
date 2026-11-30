// IF-E1-16 T04: private disposable-qualification runner (OPERATOR-QUALIFICATION-CONSTRUCTION 4 and 5.2).
// Inert on import: no env read, no spawn, no connect. Real dependencies are resolved only inside main()
// after the runner has admitted the exact source, custody directory and loopback/dev target.
import { lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SUITE_CEILING_MS = 1_800_000;
export const SQL_GROUP_MS = 120_000;
export const NATIVE_RUN_MS = 150_000;
export const CLEANUP_RESERVE_MS = 60_000;
export const SETUP_MAX_MS = 180_000;
export const COMMAND_TIMEOUT_MS = 60_000;
export const COMMAND_MAX_BUFFER = 1024 * 1024;
export const NATIVE_ADDRESS = '127.0.0.1:7233';
export const AUTHORIZATION_ENV = 'OFFSCREEN_INFERENCE_QUALIFICATION';
export const SQL_CASE_IDS = Object.freeze([
  'migrations-roles', 'historical-import', 'composite-budgets', 'reservation-dispatch',
  'settlement-claims', 'legacy-exclusion', 'sql-crash-deadline',
]);
export const NATIVE_GROUP_IDS = Object.freeze([
  'native-direct', 'native-read', 'native-unbound', 'native-replacement-replay', 'native-cancel',
]);
export const FAILURE_CODES = Object.freeze([
  'arguments-refused', 'authorization-required', 'live-required', 'ambient-target-refused', 'source-sha-invalid',
  'custody-dir-invalid', 'adapter-missing', 'source-unverifiable', 'source-sha-mismatch', 'source-dirty',
  'custody-symlink', 'custody-not-directory', 'custody-not-owned', 'custody-mode', 'custody-unverifiable',
  'native-endpoint-refused', 'dev-target-refused', 'case-set-mismatch', 'journal-unavailable',
  'ceiling-insufficient', 'group-timeout', 'case-failed', 'setup-failed', 'cleanup-ambiguous',
  'receipt-missing', 'prior-group-unresolved',
]);

const HEX40 = /^[0-9a-f]{40}$/;
const CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AMBIENT = [
  /^(DATABASE|DB|PG|POSTGRES|POSTGRESQL)[_A-Z0-9]*$/,
  /^(OPENROUTER|OPENAI|ANTHROPIC|GOOGLE|GEMINI|MISTRAL|COHERE|GROQ|AI_GATEWAY)[_A-Z0-9]*$/,
  /^(OTEL|OTLP)[_A-Z0-9]*$/,
  /^(TEMPORAL|POC)[_A-Z0-9]*$/,
  /^DOCKER_(HOST|CONTEXT|CONFIG|CERT_PATH|TLS_VERIFY)$/,
  /(API_KEY|SECRET|PASSWORD|CREDENTIAL|ACCESS_TOKEN|AUTH_TOKEN)/,
];

const fail = (code) => Object.assign(new Error(code), { code });
const staticCode = (e, fallback = 'case-failed') => (typeof e?.code === 'string' && CODE_RE.test(e.code) ? e.code : fallback);

/** Pure parser. Never echoes arguments; throws a static code. */
export function parseQualificationArgs(argv, env) {
  if (!Array.isArray(argv) || env === null || typeof env !== 'object') throw fail('arguments-refused');
  const seen = new Map();
  const names = new Set(['--live', '--source-sha', '--custody-dir']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (typeof a !== 'string' || !names.has(a) || seen.has(a)) throw fail('arguments-refused');
    if (a === '--live') { seen.set(a, true); continue; }
    const v = argv[i + 1];
    if (typeof v !== 'string' || v.startsWith('--')) throw fail('arguments-refused');
    seen.set(a, v);
    i += 1;
  }
  if (!seen.has('--live')) throw fail('live-required');
  if (!seen.has('--source-sha') || !seen.has('--custody-dir')) throw fail('arguments-refused');
  if (env[AUTHORIZATION_ENV] !== 'authorized') throw fail('authorization-required');
  for (const key of Object.keys(env)) {
    if (key !== AUTHORIZATION_ENV && env[key] !== undefined && AMBIENT.some((re) => re.test(key))) throw fail('ambient-target-refused');
  }
  const sourceSha = seen.get('--source-sha');
  if (!HEX40.test(sourceSha)) throw fail('source-sha-invalid');
  const custodyDir = seen.get('--custody-dir');
  if (!isAbsolute(custodyDir) || custodyDir.includes('\0') || custodyDir === '/') throw fail('custody-dir-invalid');
  return Object.freeze({ live: true, sourceSha, custodyDir });
}

const REQUIRED = [
  ['git', 'head'], ['git', 'clean'], ['fs', 'lstat'], ['fs', 'uid'], ['target', 'nativeAddress'], ['target', 'devTarget'],
  ['clock', 'now'], ['timer', 'set'], ['timer', 'clear'], ['fixtures', 'acquireSql'], ['fixtures', 'acquireNative'],
];

/** deps are validated at construction; nothing is invoked until run() after admission. */
export function createQualificationRunner(deps) {
  for (const [group, name] of REQUIRED) if (typeof deps?.[group]?.[name] !== 'function') throw fail('adapter-missing');
  for (const name of ['openJournal', 'createSqlCases', 'createNativeCases']) if (typeof deps[name] !== 'function') throw fail('adapter-missing');

  async function admit(sourceSha, custodyDir) {
    try {
      if (deps.git.head() !== sourceSha) return 'source-sha-mismatch';
      if (deps.git.clean() !== true) return 'source-dirty';
    } catch { return 'source-unverifiable'; }
    try {
      const st = deps.fs.lstat(custodyDir);
      if (st.isSymbolicLink()) return 'custody-symlink';
      if (!st.isDirectory()) return 'custody-not-directory';
      if (st.uid !== deps.fs.uid()) return 'custody-not-owned';
      if ((st.mode & 0o777) !== 0o700) return 'custody-mode';
    } catch { return 'custody-unverifiable'; }
    try {
      if (deps.target.nativeAddress() !== NATIVE_ADDRESS) return 'native-endpoint-refused';
    } catch { return 'native-endpoint-refused'; }
    try {
      if (!(await deps.target.devTarget())) return 'dev-target-refused';
    } catch { return 'dev-target-refused'; }
    return null;
  }

  const bounded = (fn, ms) => new Promise((resolve, reject) => {
    let done = false;
    const handle = deps.timer.set(() => { if (!done) { done = true; reject(fail('group-timeout')); } }, ms);
    Promise.resolve().then(fn).then(
      (v) => { if (!done) { done = true; deps.timer.clear(handle); resolve(v); } },
      (e) => { if (!done) { done = true; deps.timer.clear(handle); reject(e); } },
    );
  });

  async function run(input) {
    const result = { verdict: 'NOT RUN', code: null, cases: [], unrun: [], owned: [] };
    const all = [...SQL_CASE_IDS, ...NATIVE_GROUP_IDS];
    const mark = (id, status, code) => {
      const row = result.cases.find((c) => c.id === id);
      if (row) { row.status = status; if (code) row.code = code; else delete row.code; }
    };
    for (const id of all) result.cases.push({ id, status: 'NOT RUN' });
    const refuse = (code) => { result.verdict = 'REFUSED'; result.code = code; result.unrun = [...all]; return result; };

    if (!HEX40.test(input?.sourceSha ?? '') || input?.live !== true || typeof input.custodyDir !== 'string' || !isAbsolute(input.custodyDir)) {
      return refuse('arguments-refused');
    }
    const refusal = await admit(input.sourceSha, input.custodyDir);
    if (refusal) return refuse(refusal);

    let sqlCases; let nativeCases;
    try {
      sqlCases = await deps.createSqlCases();
      nativeCases = await deps.createNativeCases();
    } catch { return refuse('adapter-missing'); }
    const ids = (cs) => (Array.isArray(cs) ? cs.map((c) => c?.id) : null);
    const callable = (cs) => Array.isArray(cs) && cs.every((c) => typeof c?.run === 'function');
    if (JSON.stringify(ids(sqlCases)) !== JSON.stringify(SQL_CASE_IDS) || JSON.stringify(ids(nativeCases)) !== JSON.stringify(NATIVE_GROUP_IDS)
      || !callable(sqlCases) || !callable(nativeCases)) return refuse('case-set-mismatch');

    const admission = Object.freeze({ ok: true, live: true, sourceSha: input.sourceSha, custodyDir: input.custodyDir, address: NATIVE_ADDRESS });
    let journal;
    try { journal = await deps.openJournal({ custodyDir: input.custodyDir, sourceSha: input.sourceSha }); } catch { return refuse('journal-unavailable'); }
    const note = (event, fields = {}) => { try { journal.append({ event, ...fields }); } catch { /* receipt check below */ } };
    note('admitted', { sourceSha: input.sourceSha });

    const start = deps.clock.now();
    const remaining = () => SUITE_CEILING_MS - (deps.clock.now() - start) - CLEANUP_RESERVE_MS;
    let stopped = null; // static code that halts launching groups
    let ambiguous = false;

    const releaseBounded = async (fn) => {
      try { await bounded(fn, CLEANUP_RESERVE_MS); return true; } catch { return false; }
    };

    for (const c of sqlCases) {
      if (stopped) break;
      const need = SQL_GROUP_MS;
      const setup = Math.min(remaining() - need, SETUP_MAX_MS);
      if (setup <= 0) { stopped = 'ceiling-insufficient'; break; }
      note('group-start', { id: c.id });
      let fx;
      try { fx = await bounded(() => deps.fixtures.acquireSql(admission), setup); } catch (e) {
        mark(c.id, 'FAIL', e?.code === 'group-timeout' ? 'group-timeout' : 'setup-failed');
        result.owned.push({ kind: 'sql-fixture', group: c.id, state: 'acquire-unresolved' });
        note('group-result', { id: c.id, status: 'FAIL', code: 'setup-failed' });
        ambiguous = true; stopped = 'prior-group-unresolved';
        break;
      }
      let status = 'PASS'; let code = null;
      try {
        await bounded(() => c.run(fx), Math.min(SQL_GROUP_MS, Math.max(remaining(), 1)));
      } catch (e) { status = 'FAIL'; code = staticCode(e); }
      const released = typeof fx?.release === 'function' && await releaseBounded(async () => { if ((await fx.release()) !== true) throw fail('cleanup-ambiguous'); });
      if (!released) {
        status = 'FAIL'; code = 'cleanup-ambiguous'; ambiguous = true; stopped = 'prior-group-unresolved';
        result.owned.push({ kind: 'sql-fixture', group: c.id, state: 'release-unresolved' });
      }
      mark(c.id, status, code);
      note('group-result', { id: c.id, status, code });
    }

    if (!stopped) {
      const setup = Math.min(remaining() - NATIVE_RUN_MS, SETUP_MAX_MS);
      if (setup <= 0) stopped = 'ceiling-insufficient';
      else {
        let fx = null;
        try { fx = await bounded(() => deps.fixtures.acquireNative(admission), setup); } catch {
          for (const c of nativeCases) mark(c.id, 'FAIL', 'setup-failed');
          result.owned.push({ kind: 'native-fixture', state: 'acquire-unresolved' });
          ambiguous = true; stopped = 'prior-group-unresolved';
          note('group-result', { id: 'native', status: 'FAIL', code: 'setup-failed' });
        }
        if (fx) {
          for (const c of nativeCases) {
            if (remaining() < NATIVE_RUN_MS) { stopped = 'ceiling-insufficient'; break; }
            note('group-start', { id: c.id });
            let status = 'PASS'; let code = null;
            try { await bounded(() => c.run(fx), NATIVE_RUN_MS); } catch (e) { status = 'FAIL'; code = staticCode(e); }
            mark(c.id, status, code);
            note('group-result', { id: c.id, status, code });
          }
          const closed = typeof fx.close === 'function' && await releaseBounded(() => fx.close());
          if (!closed) {
            ambiguous = true;
            result.owned.push({ kind: 'native-fixture', state: 'close-unresolved' });
            for (const c of nativeCases) if (result.cases.find((r) => r.id === c.id).status === 'PASS') mark(c.id, 'FAIL', 'cleanup-ambiguous');
          }
        }
      }
    }

    result.unrun = result.cases.filter((c) => c.status === 'NOT RUN').map((c) => c.id);
    if (ambiguous) result.code = 'cleanup-ambiguous';
    else if (result.unrun.length > 0) result.code = stopped ?? 'ceiling-insufficient';
    const allPass = result.cases.every((c) => c.status === 'PASS');
    note('final', { unrun: result.unrun.length, owned: result.owned.length, ambiguous });
    let receipt = null;
    try { receipt = await journal.close(); } catch { receipt = null; }
    const receiptOk = receipt !== null && typeof receipt === 'object' && receipt.ok === true && Number.isInteger(receipt.records) && receipt.records > 0;
    if (allPass && !ambiguous && receiptOk) result.verdict = 'PASS';
    else {
      result.verdict = result.cases.some((c) => c.status === 'FAIL') || ambiguous ? 'FAIL' : 'NOT RUN';
      if (allPass && !ambiguous && !receiptOk) { result.verdict = 'FAIL'; result.code = 'receipt-missing'; }
    }
    if (result.unrun.length > 0 && result.verdict === 'PASS') result.verdict = 'NOT RUN';
    return result;
  }

  return Object.freeze({ run });
}

// ---------------------------------------------------------------------------------------------------------
// Live wiring: only reachable from main() (never at import). Not exercised by source proof.
// ---------------------------------------------------------------------------------------------------------
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));

/** Sanitized bounded command adapter; arguments are never echoed. */
export function createCommandAdapter(spawn = spawnSync) {
  return (command, args = []) => {
    try {
      const r = spawn(command, args, { encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS, maxBuffer: COMMAND_MAX_BUFFER, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      return { ok: r.status === 0 && !r.error, stdout: String(r.stdout ?? ''), stderr: r.status === 0 ? '' : 'command-failed' };
    } catch { return { ok: false, stdout: '', stderr: 'command-failed' }; }
  };
}

function liveDeps(args, env) {
  const cmd = createCommandAdapter();
  const gitOut = (a) => { const r = cmd('git', ['-C', ROOT, ...a]); if (!r.ok) throw fail('source-unverifiable'); return r.stdout.trim(); };
  const lazy = (rel) => import(new URL(rel, import.meta.url).href);
  const fetchCounter = (() => { let n = 0; return { post: async () => { n += 1; }, count: () => n }; })();
  let attempt = 0;
  const acquireSql = async (admission) => {
    const { createFixtureDb } = await lazy('./fixture-db.mjs');
    const { Client, Pool } = (await import('pg')).default ?? (await import('pg'));
    const db = await import('@offscreen/db');
    const migrate = await import('@offscreen/db/migrate');
    return createFixtureDb(admission, {
      run: cmd, Client, Pool, custodyDir: admission.custodyDir, sourceSha: admission.sourceSha,
      migrationsDir: join(ROOT, 'packages/db/migrations'), createDatabase: db.createDatabase, applyMigrations: migrate.applyMigrations, env,
    });
  };
  return {
    git: { head: () => gitOut(['rev-parse', 'HEAD']), clean: () => gitOut(['status', '--porcelain']) === '' },
    fs: { lstat: (p) => lstatSync(p), uid: () => process.getuid?.() },
    target: {
      nativeAddress: () => NATIVE_ADDRESS,
      devTarget: async () => (await lazy('../../../../../infra/platform/common/commands.mjs')).assertPlatformTarget('dev'),
    },
    clock: { now: () => Date.now() },
    timer: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h) },
    openJournal: async ({ custodyDir }) => {
      const { openResourceJournal } = await lazy('./fixture-db.mjs');
      const j = openResourceJournal(custodyDir, 'runner-journal.ndjson');
      let records = 0;
      return { append: (e) => { j.append(e); records += 1; }, close: () => { j.close(); return { ok: true, records }; } };
    },
    createSqlCases: async () => {
      const { createSqlCases } = await lazy('./sql-cases.mjs');
      const { createSqlHarness } = await lazy('./fixture-db.mjs');
      return createSqlCases({ harness: createSqlHarness({ fetchCounter }) });
    },
    createNativeCases: async () => (await lazy('./native-cases.mjs')).createNativeCases({}),
    fixtures: {
      acquireSql,
      acquireNative: async (admission) => {
        const nativeCases = await lazy('./native-cases.mjs');
        const infra = await lazy('../../../../../infra/verification/smoke/temporal/qualify.mjs');
        const { createSqlHarness } = await lazy('./fixture-db.mjs');
        // Fresh SQL fixture dedicated to the native group (its own journal intent/ack events); never a reused fixture.
        const sql = await acquireSql(admission);
        attempt += 1;
        const attemptId = `${Date.now().toString(16)}${attempt}`;
        let journal = null; let native = null; let harness = null;
        const cleanup = async () => {
          const outcomes = { native: 'absent', harness: 'absent', sql: 'absent' };
          if (native) { try { await native.close(); outcomes.native = 'closed'; } catch { outcomes.native = 'failed'; } }
          try { journal?.close(); } catch { /* journal close is best effort */ }
          if (harness) { try { await harness.dispose(); outcomes.harness = 'disposed'; } catch { outcomes.harness = 'failed'; } }
          try { outcomes.sql = (await sql.release()) === true ? 'released' : 'failed'; } catch { outcomes.sql = 'failed'; }
          return outcomes;
        };
        try {
          journal = infra.openCustodyJournal({ path: join(admission.custodyDir, `native-custody-${attemptId}.jsonl`), sourceSha: admission.sourceSha, attemptId });
          native = await nativeCases.createNativeFixture({ address: admission.address, recordCustody: (row) => journal.append(row), attemptId });
          const fake = nativeCases.createFakeProvider();
          const adapters = await nativeCases.createNativeCustodyAdapters(native);
          harness = await createSqlHarness({ fetchCounter: { post: async () => {}, count: () => fake.count() }, native: adapters })(sql);
          const workerModule = await import('@temporalio/worker');
          return Object.freeze({
            native, sql, harness, fake, workerModule,
            // Ordered close: native cleanup -> harness.dispose -> SQL release; each outcome reported; any failure is ambiguous.
            close: async () => {
              const outcomes = await cleanup();
              if (outcomes.native === 'failed' || outcomes.harness === 'failed' || outcomes.sql === 'failed') throw Object.assign(fail('cleanup-ambiguous'), { outcomes });
              return outcomes;
            },
          });
        } catch (error) {
          const outcomes = await cleanup();
          throw Object.assign(fail(staticCode(error, 'setup-failed')), { outcomes });
        }
      },
    },
  };
}

function summarize(result) {
  return JSON.stringify({
    verdict: result.verdict, code: result.code,
    cases: result.cases.map((c) => (c.code ? { id: c.id, status: c.status, code: c.code } : { id: c.id, status: c.status })),
    unrun: result.unrun, owned: result.owned,
  });
}

export async function main(argv, env, deps) {
  const out = deps?.stdout ?? ((line) => console.log(line));
  let args;
  try { args = parseQualificationArgs(argv, env); } catch (e) {
    out(JSON.stringify({ verdict: 'REFUSED', code: FAILURE_CODES.includes(e?.code) ? e.code : 'arguments-refused' }));
    return 2;
  }
  let runner;
  try { runner = createQualificationRunner(deps ?? liveDeps(args, env)); } catch (e) {
    out(JSON.stringify({ verdict: 'REFUSED', code: FAILURE_CODES.includes(e?.code) ? e.code : 'adapter-missing' }));
    return 2;
  }
  const result = await runner.run(args);
  out(summarize(result));
  if (result.verdict === 'PASS') return 0;
  return result.verdict === 'REFUSED' ? 2 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2), process.env));
}
