// IF-E1-16 T04 / IF-E1-17 T05: private disposable-qualification runner (OPERATOR-QUALIFICATION-CONSTRUCTION 4 and 5.2/5.4).
// Inert on import: no env read, no spawn, no connect. Real dependencies are resolved only inside main()
// after the runner has admitted the exact source, custody directory and loopback/dev target.
// Exit codes (main): 0 PASS (complete `all` scope with journal correspondence), 1 FAIL / NOT RUN, 2 REFUSED, 3 PARTIAL
// (successful `sql` or `native` scoped run; never a qualification PASS).
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { checkDeadline, createClockReader, createPhaseCommand, deriveCleanupControl, remainingDeadlineMs, timingError } from './deadline-control.mjs';

export const SUITE_CEILING_MS = 1_800_000;
export const CLEANUP_RESERVE_MS = 60_000;
export const SETTLE_GRACE_MS = 10_000;
export const SQL_SETUP_MS = 60_000;
export const SQL_RUN_MS = 120_000;
export const SQL_RELEASE_MS = 30_000;
export const NATIVE_SETUP_MS = 90_000;
export const NATIVE_RUN_MS = 150_000;
export const NATIVE_CLOSE_MS = 60_000;
export const SQL_GROUP_MS = SQL_RUN_MS; // compatibility alias
export const SETUP_MAX_MS = NATIVE_SETUP_MS; // compatibility alias (largest setup bound)
/** native-cancel consists of two distinct Runs (known, unknown): its bound is two Run bounds; grace is added by bounded(). */
export const nativeGroupBoundMs = (id) => (id === 'native-cancel' ? 2 * NATIVE_RUN_MS : NATIVE_RUN_MS);
/** Worst case of one SQL group: three phases plus a settle grace each. */
export const SQL_GROUP_WORST_MS = SQL_SETUP_MS + SQL_RUN_MS + SQL_RELEASE_MS + 3 * SETTLE_GRACE_MS;
export const COMMAND_TIMEOUT_MS = 60_000;
export const COMMAND_MAX_BUFFER = 1024 * 1024;
export const NATIVE_COMMAND_DEFAULT_MS = 15_000; // platform default preserved for the injected namespace/target command
export const NATIVE_ADDRESS = '127.0.0.1:7233';
export const AUTHORIZATION_ENV = 'OFFSCREEN_INFERENCE_QUALIFICATION';
export const SCOPES = Object.freeze(['sql', 'native', 'all']);
export const SQL_CASE_IDS = Object.freeze([
  'migrations-roles', 'historical-import', 'composite-budgets', 'reservation-dispatch',
  'settlement-claims', 'legacy-exclusion', 'sql-crash-deadline',
]);
/** Frozen ordered fixture-segment registry: each SQL group runs these named segments sequentially, one owned PostgreSQL fixture each. */
export const SQL_SEGMENT_IDS = Object.freeze({
  'migrations-roles': Object.freeze(['roles']),
  'historical-import': Object.freeze(['historical-import', 'history-projection']),
  'composite-budgets': Object.freeze(['account-evolution', 'shared-platform', 'scope-and-rollback', 'rolling-retention']),
  'reservation-dispatch': Object.freeze(['reservation-replay', 'dispatch-lost-armed', 'dispatch-lost-control', 'dispatch-authority-races']),
  'settlement-claims': Object.freeze(['same-issuer', 'legacy-collision', 'issuer-namespaces', 'settlement-replay', 'reconciliation', 'overrun']),
  'legacy-exclusion': Object.freeze(['retained-receipt-modes', 'pristine-cutover-negatives']),
  'sql-crash-deadline': Object.freeze(['safe-recovery', 'dispatch-before-post', 'dispatch-after-post', 'response-before-settle', 'deadline-held', 'cancel-unknown']),
});
/** Worst case of one segment: setup + remaining group execution + release, each followed by a settle grace. */
export const segmentWorstMs = (execLeftMs) => SQL_SETUP_MS + execLeftMs + SQL_RELEASE_MS + 3 * SETTLE_GRACE_MS;
const segmentRid = (group, segment) => `sql/${group}/${segment}`;
/** Only plain immutable data may cross a segment boundary: never handles, clients, permits, functions or fixture contexts. */
export function plainEvidence(v, depth = 0) {
  if (depth > 12) throw fail('evidence-invalid');
  if (v === null || ['string', 'boolean'].includes(typeof v)) return v;
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw fail('evidence-invalid'); return v; }
  if (Array.isArray(v)) return Object.freeze(v.map((x) => plainEvidence(x, depth + 1)));
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.freeze(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainEvidence(x, depth + 1)])));
  }
  throw fail('evidence-invalid');
}
/** Sanitized proof facts: primitive top-level values only (booleans, finite numbers, short plain tokens); nested data is reduced to its digest. */
export function sanitizeFacts(plain) {
  const facts = {};
  for (const [k, v] of Object.entries(plain ?? {})) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) facts[k] = v;
    else if (typeof v === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(v)) facts[k] = v;
  }
  return facts;
}
export const NATIVE_GROUP_IDS = Object.freeze([
  'native-direct', 'native-read', 'native-unbound', 'native-replacement-replay', 'native-cancel',
]);
export const FAILURE_CODES = Object.freeze([
  'arguments-refused', 'authorization-required', 'live-required', 'ambient-target-refused', 'source-sha-invalid',
  'custody-dir-invalid', 'adapter-missing', 'source-unverifiable', 'source-sha-mismatch', 'source-dirty',
  'custody-symlink', 'custody-not-directory', 'custody-not-owned', 'custody-mode', 'custody-unverifiable',
  'native-endpoint-refused', 'dev-target-refused', 'case-set-mismatch', 'journal-unavailable',
  'ceiling-insufficient', 'group-timeout', 'case-failed', 'setup-failed', 'cleanup-ambiguous',
  'receipt-missing', 'prior-group-unresolved', 'aborted', 'journal-write-failed', 'journal-correspondence-failed',
  'clock-invalid', 'ceiling-exceeded',
]);

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const GENESIS = '0'.repeat(64);
const RECEIPT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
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
const idsFor = (scope) => (scope === 'sql' ? [...SQL_CASE_IDS] : scope === 'native' ? [...NATIVE_GROUP_IDS] : [...SQL_CASE_IDS, ...NATIVE_GROUP_IDS]);

/** Pure parser. Never echoes arguments; throws a static code. `--scope` is optional (default all); invalid/empty/repeated refuses. */
export function parseQualificationArgs(argv, env) {
  if (!Array.isArray(argv) || env === null || typeof env !== 'object') throw fail('arguments-refused');
  const seen = new Map();
  const names = new Set(['--live', '--source-sha', '--custody-dir', '--scope']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (typeof a !== 'string' || !names.has(a) || seen.has(a)) throw fail('arguments-refused');
    if (a === '--live') { seen.set(a, true); continue; }
    const v = argv[i + 1];
    if (typeof v !== 'string' || v.startsWith('--')) throw fail('arguments-refused');
    if (a === '--scope' && !SCOPES.includes(v)) throw fail('arguments-refused');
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
  return Object.freeze({ live: true, sourceSha, custodyDir, scope: seen.get('--scope') ?? 'all' });
}

/**
 * Re-reads the journal file and checks it against the in-memory result: valid seq/prevHash chain, first record admitted with the
 * exact source and scope, final record agreeing with the result (sourceSha, scope, unrun, owned), exactly one terminal group-result per
 * launched group matching the result row, and every resource lifecycle resolved (intent -> acquired -> released, or explicit
 * unresolved-intent / resource-unresolved reflected in owned[]). Returns {ok, reasons[]}; never PASS-capable on any mismatch.
 */
export function verifyJournalCorrespondence(result, journalPath, receipt = null) {
  const reasons = [];
  const bad = (r) => { if (!reasons.includes(r)) reasons.push(r); };
  let text;
  try { text = readFileSync(journalPath, 'utf8'); } catch { return { ok: false, reasons: ['journal-unreadable'] }; }
  if (text === '' || !text.endsWith('\n')) return { ok: false, reasons: ['journal-truncated'] };
  const lines = text.slice(0, -1).split('\n');
  const recs = [];
  let prev = GENESIS;
  for (let i = 0; i < lines.length; i += 1) {
    let r;
    try { r = JSON.parse(lines[i]); } catch { return { ok: false, reasons: ['journal-invalid-line'] }; }
    if (r?.seq !== i || r.prevHash !== prev) return { ok: false, reasons: ['journal-chain-broken'] };
    prev = createHash('sha256').update(lines[i]).digest('hex');
    recs.push(r);
  }
  if (receipt !== null) {
    if (receipt?.records !== recs.length) bad('receipt-records-mismatch');
    if (receipt?.lastHash !== prev) bad('receipt-hash-mismatch');
  }
  const first = recs[0]; const last = recs[recs.length - 1];
  if (first?.event !== 'admitted') bad('first-not-admitted');
  if (first?.sourceSha !== result?.sourceSha) bad('source-sha-mismatch');
  if (first?.scope !== result?.scope) bad('scope-mismatch');
  if (last?.event !== 'final' || recs.filter((r) => r.event === 'final').length !== 1) bad('final-missing');
  else {
    if (last.sourceSha !== result.sourceSha) bad('final-source-sha-mismatch');
    if (last.scope !== result.scope) bad('final-scope-mismatch');
    if (JSON.stringify(last.unrun) !== JSON.stringify(result.unrun)) bad('final-unrun-mismatch');
    const ids = (a) => JSON.stringify((Array.isArray(a) ? a : []).map((o) => o?.resourceId).sort());
    if (ids(last.owned) !== ids(result.owned)) bad('final-owned-mismatch');
    // IF-E1-22: measured elapsed receipt and reconciliation-only hints must equal the result exactly
    const okElapsed = (v) => Number.isInteger(v) && v >= 0;
    if (!okElapsed(last.elapsedMs) || last.elapsedMs !== result.elapsedMs) bad('final-elapsed-mismatch');
    const candidate = (result?.cases ?? []).length > 0 && result.cases.every((c) => c.status === 'PASS') && (result.unrun ?? []).length === 0;
    if (candidate && !(last.elapsedMs < SUITE_CEILING_MS)) bad('final-elapsed-exceeds-ceiling');
    const hints = (a) => JSON.stringify(Array.isArray(a) ? a : null);
    if (hints(last.lateObservations) !== hints(result.lateObservations)) bad('final-late-observations-mismatch');
    const events = recs.filter((r) => r.event === 'late-observed').map((r) => { const o = { resourceId: r.resourceId, ownerReceiptId: r.ownerReceiptId, reconciliationOnly: r.reconciliationOnly }; if (r.nativeOperationId !== undefined) o.nativeOperationId = r.nativeOperationId; return o; });
    if (hints(events) !== hints(last.lateObservations)) bad('late-observed-journal-mismatch');
  }
  const started = recs.filter((r) => r.event === 'group-start').map((r) => r.id);
  for (const id of started) if (started.filter((x) => x === id).length !== 1) bad('group-start-duplicate');
  const terminal = recs.filter((r) => r.event === 'group-result');
  for (const id of started) if (terminal.filter((r) => r.id === id).length !== 1) bad('group-result-missing');
  for (const r of terminal) if (!started.includes(r.id)) bad('group-result-unlaunched');
  for (const row of result?.cases ?? []) {
    const t = terminal.find((r) => r.id === row.id);
    if (row.status === 'NOT RUN') {
      // A group that was never started has no records. A partially executed NOT RUN group is explicitly journaled as NOT RUN.
      if (!started.includes(row.id)) { if (t) bad('unrun-group-launched'); continue; }
      if (!t || t.status !== 'NOT RUN' || (t.code ?? null) !== (row.code ?? null)) bad('unrun-group-launched');
      continue;
    }
    if (!t || t.status !== row.status || (t.code ?? null) !== (row.code ?? null)) bad('group-result-mismatch');
  }
  // ---- SQL fixture segments: exact ordered registry per started group, one start and one result each, evidence per PASS ----
  const segStarts = recs.filter((r) => r.event === 'segment-start');
  const segResults = recs.filter((r) => r.event === 'segment-result');
  const sqlGroups = started.filter((id) => SQL_CASE_IDS.includes(id));
  for (const g of new Set([...sqlGroups, ...segStarts.map((r) => r.group), ...segResults.map((r) => r.group)])) {
    const registry = SQL_SEGMENT_IDS[g];
    if (!registry || !started.includes(g)) { bad('segment-unregistered'); continue; }
    const st = segStarts.filter((r) => r.group === g).map((r) => r.id);
    const rs = segResults.filter((r) => r.group === g).map((r) => r.id);
    if (st.some((id, i) => id !== registry[i]) || st.length > registry.length) bad('segment-order-invalid'); // omitted-in-the-middle, repeated, out-of-order, substituted
    if (new Set(st).size !== st.length || new Set(rs).size !== rs.length) bad('segment-repeated');
    if (JSON.stringify(rs) !== JSON.stringify(st.slice(0, rs.length)) || rs.length > st.length) bad('segment-result-mismatch');
    const gr = terminal.find((r) => r.id === g);
    const rowStatus = (result?.cases ?? []).find((c) => c.id === g)?.status;
    if (gr?.status === 'PASS' || rowStatus === 'PASS') {
      if (JSON.stringify(st) !== JSON.stringify(registry) || JSON.stringify(rs) !== JSON.stringify(registry)) bad('group-pass-incomplete-segment');
      if (segResults.filter((r) => r.group === g).some((r) => r.status !== 'PASS')) bad('group-pass-incomplete-segment');
      if (Array.isArray(gr?.segments) && JSON.stringify(gr.segments) !== JSON.stringify(registry)) bad('group-segments-mismatch');
    }
    if (segResults.some((x) => x.group === g && x.status === 'NOT RUN')) bad('segment-notrun-code-invalid'); // a segment result is only PASS or FAIL: partial/time-budget NOT RUN is group-level, never a segment row
    for (const r of segResults.filter((x) => x.group === g && x.status === 'PASS')) {
      const rid = segmentRid(g, r.id);
      if (!recs.some((x) => (x.event === 'resource-acquired' || x.event === 'late-acquired') && (x.resourceId === rid || String(x.resourceId).startsWith(`${rid}/`)))) bad('segment-resource-unacknowledged');
    }
  }
  const intentIds = recs.filter((r) => r.event === 'resource-intent').map((r) => r.resourceId);
  if (new Set(intentIds).size !== intentIds.length) bad('duplicate-acquisition-identity');
  for (const id of intentIds) {
    if (typeof id !== 'string' || !id.startsWith('sql/')) continue;
    const [, g, sg] = id.split('/');
    if (!SQL_SEGMENT_IDS[g]?.includes(sg)) bad('resource-identity-invalid');
  }
  const life = new Map(); // resourceId -> state
  const segOf = (id) => { const m = /^(sql\/[^/]+\/[^/]+)(\/|$)/.exec(String(id)); return m ? m[1] : null; };
  const step = (id, from, to) => { const cur = life.get(id) ?? 'none'; if (!from.includes(cur)) bad('resource-lifecycle-invalid'); life.set(id, to); };
  for (const r of recs) {
    const id = r.resourceId;
    if (r.event === 'segment-start') {
      // sequential isolation: every earlier SQL fixture must be released or explicitly unresolved before the next segment starts
      for (const [rid, st] of life) if (segOf(rid) !== null && (st === 'intent' || st === 'acquired' || st === 'late-acquired')) bad('segment-overlap');
    }
    switch (r.event) {
      case 'resource-intent': step(id, ['none', 'released', 'unresolved-intent', 'unresolved'], 'intent'); break;
      case 'resource-acquired': step(id, ['none', 'intent'], 'acquired'); break;
      case 'late-acquired': step(id, ['none', 'intent', 'acquired', 'unresolved-intent'], 'late-acquired'); break;
      case 'resource-released': step(id, ['acquired', 'late-acquired'], 'released'); break;
      case 'resource-unresolved': step(id, ['acquired', 'late-acquired', 'intent'], 'unresolved'); break;
      case 'unresolved-intent': step(id, ['intent'], 'unresolved-intent'); break;
      default: break;
    }
  }
  if (Array.isArray(result?.custody)) {
    // Acknowledged resource identity: every acknowledgment record names a custody row with the same owner receipt, and every
    // released row was acknowledged exactly once.
    const rows = new Map(result.custody.map((r) => [r.resourceId, r]));
    const acked = new Map();
    for (const r of recs) {
      if (r.event !== 'resource-acquired' && r.event !== 'late-acquired') continue;
      const c = rows.get(r.resourceId);
      if (!c || (r.ownerReceiptId ?? null) !== (c.ownerReceiptId ?? null)) bad('acknowledged-resource-mismatch');
      acked.set(r.resourceId, (acked.get(r.resourceId) ?? 0) + 1);
    }
    for (const c of result.custody) if (c.state === 'released' && !acked.has(c.resourceId)) bad('released-without-acknowledgment');
  }
  // A passing native group requires its custody file: recorded, present, hash-equal, and the native fixture closed.
  if ((result?.cases ?? []).some((c) => NATIVE_GROUP_IDS.includes(c.id) && c.status === 'PASS')) {
    const cs = recs.filter((r) => r.event === 'native-custody');
    const nc = cs[0];
    if (cs.length !== 1 || typeof nc.file !== 'string' || nc.file === '' || nc.file !== basename(nc.file) || !HEX64.test(String(nc.finalHash ?? '')) || nc.closed !== true) bad('native-custody-missing');
    else {
      let h = null;
      try { h = createHash('sha256').update(readFileSync(join(dirname(journalPath), nc.file))).digest('hex'); } catch { h = null; }
      if (h !== nc.finalHash) bad('native-custody-hash-mismatch');
    }
  }
  const owned = new Set((result?.owned ?? []).map((o) => o?.resourceId));
  for (const [id, state] of life) {
    if (state === 'released') continue;
    if (state === 'unresolved' || state === 'unresolved-intent') { if (!owned.has(id)) bad('unresolved-not-in-owned'); } else bad('resource-unreleased');
  }
  return { ok: reasons.length === 0, reasons };
}

const REQUIRED = [
  ['git', 'head'], ['git', 'clean'], ['fs', 'lstat'], ['fs', 'uid'], ['target', 'nativeAddress'], ['target', 'devTarget'],
  ['clock', 'now'], ['timer', 'set'], ['timer', 'clear'], ['fixtures', 'acquireSql'], ['fixtures', 'acquireNative'],
];

/**
 * deps are validated at construction; nothing is invoked until run() after admission.
 * Fixture contract (T05): acquireSql/acquireNative(admission, {signal, deadlineMs, journal}); the returned fixture's
 * run(fx, {signal, deadlineMs}), release({signal, deadlineMs}) / close({signal, deadlineMs}); optional fx.attach({signal, deadlineMs})
 * is called before each run so ctx.checkpoint() observes the abort. `journal.append(rec)` records resource lifecycle events
 * (resource-intent BEFORE acquisition, resource-acquired with ownerReceiptId, resource-released|resource-unresolved);
 * `journal.child(name)` derives a sub-resource id.
 */
export function createQualificationRunner(deps) {
  for (const [group, name] of REQUIRED) if (typeof deps?.[group]?.[name] !== 'function') throw fail('adapter-missing');
  for (const name of ['openJournal', 'createSqlCases', 'createNativeCases']) if (typeof deps[name] !== 'function') throw fail('adapter-missing');
  const verifyCorrespondence = deps.verifyCorrespondence ?? verifyJournalCorrespondence;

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

  async function run(input) {
    const scope = input?.scope ?? 'all';
    const scopeOk = SCOPES.includes(scope);
    const all = idsFor(scopeOk ? scope : 'all');
    const result = { verdict: 'NOT RUN', code: null, sourceSha: HEX40.test(input?.sourceSha ?? '') ? input.sourceSha : null, scope: scopeOk ? scope : null, cases: [], unrun: [], owned: [], custody: [], lateObservations: [], elapsedMs: null, finishedElapsedMs: null, journal: null };
    const mark = (id, status, code) => {
      const row = result.cases.find((c) => c.id === id);
      if (row) { row.status = status; if (code) row.code = code; else delete row.code; }
    };
    for (const id of all) result.cases.push({ id, status: 'NOT RUN' });
    const refuse = (code) => { result.verdict = 'REFUSED'; result.code = code; result.unrun = [...all]; return result; };

    if (!scopeOk || !HEX40.test(input?.sourceSha ?? '') || input?.live !== true || typeof input.custodyDir !== 'string' || !isAbsolute(input.custodyDir)) {
      return refuse('arguments-refused');
    }
    // One validated, latching monotonic clock for the whole run (EXECUTION 1): never repaired by a later sample.
    const clk = createClockReader(deps.clock.now);
    const start = clk.sample();
    if (start === null) return refuse('clock-invalid');
    const hardEnd = start + SUITE_CEILING_MS;
    const refusal = await admit(input.sourceSha, input.custodyDir);
    if (refusal) return refuse(refusal);

    const wantSql = scope !== 'native'; const wantNative = scope !== 'sql';
    let sqlCases = []; let nativeCases = [];
    try {
      if (wantSql) sqlCases = await deps.createSqlCases();
      if (wantNative) nativeCases = await deps.createNativeCases();
    } catch { return refuse('adapter-missing'); }
    const ids = (cs) => (Array.isArray(cs) ? cs.map((c) => c?.id) : null);
    const callable = (cs) => Array.isArray(cs) && cs.every((c) => typeof c?.run === 'function');
    const segmentsOk = (cs) => Array.isArray(cs) && cs.every((c) => Array.isArray(c?.segments) && JSON.stringify(c.segments.map((x) => x?.id)) === JSON.stringify(SQL_SEGMENT_IDS[c.id]) && c.segments.every((x) => typeof x?.run === 'function'));
    if ((wantSql && (JSON.stringify(ids(sqlCases)) !== JSON.stringify(SQL_CASE_IDS) || !segmentsOk(sqlCases)))
      || (wantNative && (JSON.stringify(ids(nativeCases)) !== JSON.stringify(NATIVE_GROUP_IDS) || !callable(nativeCases)))) return refuse('case-set-mismatch');

    const admission = Object.freeze({ ok: true, live: true, sourceSha: input.sourceSha, custodyDir: input.custodyDir, address: NATIVE_ADDRESS, scope });
    if (clk.sample() === null) return refuse('clock-invalid'); // no admitted journal exists yet
    let journal;
    try { journal = await deps.openJournal({ custodyDir: input.custodyDir, sourceSha: input.sourceSha, scope }); } catch { return refuse('journal-unavailable'); }

    // ---- journal: an append failure is fatal for the run (stop launching, clean up, FAIL) ----
    let journalFailed = false;
    const emit = (event, fields = {}) => {
      if (journalFailed) throw fail('journal-write-failed');
      try { journal.append({ event, ...fields }); } catch { journalFailed = true; throw fail('journal-write-failed'); }
    };
    const note = (event, fields) => { try { emit(event, fields); return true; } catch { return false; } };

    // ---- resource custody table (every row's lifecycle is journaled) ----
    const custody = new Map();
    const row = (id, kind, group) => { let r = custody.get(id); if (!r) { r = { resourceId: id, kind, group, state: 'none', ownerReceiptId: null }; custody.set(id, r); } return r; };
    let disposalFailed = false;
    let ambiguous = false; let unsettled = false;

    // ---- phase state (IF-E1-22 1.1/1.2): active token per resource root, absolute-grace fence, originating-phase context ----
    const phaseContext = new AsyncLocalStorage();
    const active = new Map(); // root rid -> current phase token
    const fenced = new Set(); // root rids that crossed absolute grace (or lost the clock): permanently immutable
    let sealed = false;
    const lateObservations = [];
    const addHint = (resourceId, ownerReceiptId, nativeOperationId) => {
      if (sealed || typeof resourceId !== 'string' || typeof ownerReceiptId !== 'string' || !RECEIPT_ID.test(ownerReceiptId)) return;
      if (lateObservations.some((h) => h.resourceId === resourceId && h.ownerReceiptId === ownerReceiptId)) return;
      const h = { resourceId, ownerReceiptId, reconciliationOnly: true };
      if (Number.isInteger(nativeOperationId) && nativeOperationId > 0) h.nativeOperationId = nativeOperationId;
      lateObservations.push(h);
      note('late-observed', { ...h });
    };
    const guard = (root, id, rec) => {
      if (sealed) throw fail('group-timeout');
      const cur = active.get(root);
      if (fenced.has(root) || !cur || phaseContext.getStore() !== cur) throw fail('group-timeout'); // obsolete token / fenced prefix / no originating phase
      const hint = rec?.event === 'resource-acquired' && typeof rec.ownerReceiptId === 'string' && RECEIPT_ID.test(rec.ownerReceiptId)
        ? { resourceId: id, ownerReceiptId: rec.ownerReceiptId, nativeOperationId: rec.nativeOperationId } : undefined;
      cur.observe(undefined, hint, false);
      if (cur.terminal) throw fail(clk.isInvalid() ? 'clock-invalid' : 'group-timeout');
      const t = clk.sample();
      if (t === null) throw fail('clock-invalid');
      if (t >= cur.D && (rec?.event === 'resource-intent' || /^(?!unresolved).*-intent$/.test(String(rec?.event)))) throw fail('group-timeout'); // no new ordinary effect on expired D
    };
    const facade = (rid, kind, group, root = rid) => Object.freeze({
      append(rec) {
        const id = typeof rec?.resourceId === 'string' ? rec.resourceId : rid;
        guard(root, id, rec);
        const r = row(id, rec?.kind ?? kind, group);
        const acknowledged = r.state === 'acquired' || r.state === 'late-acquired';
        if (rec?.event === 'resource-acquired' && acknowledged) {
          // A repeated same-ID confirmation is not a second acknowledgment; a different ID is a contradiction (original ID kept).
          if ((rec.ownerReceiptId ?? null) === r.ownerReceiptId) return;
          ambiguous = true;
          throw fail('cleanup-ambiguous');
        }
        if (rec?.event === 'resource-intent') r.state = 'intent';
        else if (rec?.event === 'resource-acquired') { r.state = 'acquired'; r.ownerReceiptId = rec.ownerReceiptId ?? null; }
        else if (rec?.event === 'resource-released') r.state = 'released';
        else if (rec?.event === 'resource-unresolved') r.state = 'unresolved';
        else if (rec?.event === 'resource-disposed' && rec.ok === false) disposalFailed = true;
        const { event, ...rest } = rec;
        // After an acknowledged acquisition a journal failure must not abort the owner's cleanup: the custody table still
        // records the outcome and journalFailed already makes the run FAIL.
        if (acknowledged && (event === 'resource-released' || event === 'resource-unresolved' || event === 'resource-disposed')) { note(event, { ...rest, resourceId: id, group }); return; }
        emit(event, { ...rest, resourceId: id, group });
      },
      child: (name) => facade(`${rid}/${name}`, name, group, root),
    });
    const under = (rid) => [...custody.values()].filter((r) => r.resourceId === rid || r.resourceId.startsWith(`${rid}/`));
    /** After a failed/aborted acquisition: unacknowledged intents become unresolved-intent (never destroyed); acknowledged but unresolved become resource-unresolved. */
    const settleUnresolved = (rid) => {
      for (const r of under(rid)) {
        if (r.state === 'intent') { r.state = 'unresolved-intent'; note('unresolved-intent', { resourceId: r.resourceId, group: r.group }); }
        else if (r.state === 'acquired' || r.state === 'late-acquired') { r.state = 'unresolved'; note('resource-unresolved', { resourceId: r.resourceId, group: r.group, via: 'runner' }); }
      }
    };
    /** After the owner-receipt release/close attempt for a group: ok -> acquired/late rows released; otherwise unresolved. */
    const finishRows = (rid, ok, via) => {
      if (!ok) { settleUnresolved(rid); return; }
      for (const r of under(rid)) {
        if (r.state === 'acquired' || r.state === 'late-acquired') { r.state = 'released'; note('resource-released', { resourceId: r.resourceId, group: r.group, via }); }
        else if (r.state === 'intent') { r.state = 'unresolved-intent'; note('unresolved-intent', { resourceId: r.resourceId, group: r.group }); }
      }
    };

    const remaining = () => { const t = clk.sample(); return t === null ? -Infinity : hardEnd - t - CLEANUP_RESERVE_MS; };
    const timeHalt = () => (clk.isInvalid() ? 'clock-invalid' : 'ceiling-insufficient');
    let halt = null; // static code that stops launching any further group
    let sqlStopped = false; let nativeStopped = false;

    /**
     * Absolute-deadline phase (EXECUTION 1.1). D = min(now+ms, hardEnd), G = min(hardEnd, D+grace). The deadline timer is armed BEFORE
     * fn is invoked; every decision uses the checked monotonic observation at the handler (timer, completion, facade, owns), never
     * timer state. One shared one-shot terminalization path; `settled` and `cleanupAllowed` are independent.
     * Rejects group-timeout {settled, cleanupAllowed[, lateFulfilled, lateValue (cleanup only)]} or clock-invalid.
     */
    const bounded = (fn, ms, { rid = null, kind = 'evidence', onLate } = {}) => new Promise((resolve, reject) => {
      const t0 = clk.sample();
      if (t0 === null) { reject(timingError('clock-invalid', { settled: true, cleanupAllowed: false })); return; }
      const D = Math.min(t0 + ms, hardEnd);
      if (!(ms > 0) || !(D > t0) || (rid !== null && fenced.has(rid))) { reject(timingError('group-timeout', { settled: true, cleanupAllowed: false })); return; }
      const G = Math.min(hardEnd, D + SETTLE_GRACE_MS);
      const ac = new AbortController();
      const timers = [];
      const token = { rid, kind, D, G, terminal: false, aborted: false, observe: null };
      const clearAll = () => { for (const h of timers) { try { deps.timer.clear(h); } catch { /* inert */ } } timers.length = 0; };
      const retire = () => { if (rid !== null && active.get(rid) === token) active.delete(rid); };
      const abortOnce = () => { if (token.aborted) return; token.aborted = true; try { ac.abort(fail('aborted')); } catch { /* listener errors never escape */ } };
      const arm = (delay) => { try { timers.push(deps.timer.set(() => token.observe(undefined, undefined, true), Math.max(1, Math.ceil(delay)))); } catch { /* observed by completion/facade */ } };
      const ctl = Object.freeze({
        signal: ac.signal, deadlineMs: D, now: () => clk.now(), cleanupDeadlineMs: G,
        owns: () => { token.observe(undefined, undefined, false); return !token.terminal && (rid === null || (!fenced.has(rid) && active.get(rid) === token)); },
      });
      const endHard = (code, completion, hint) => {
        const wasFenced = rid !== null && fenced.has(rid);
        token.terminal = true; retire(); clearAll();
        if (rid !== null) fenced.add(rid);
        abortOnce();
        if (code === 'group-timeout' && !wasFenced) {
          // reconciliation-only hint at the first grace crossing (no cleanup authority, no lifecycle transition)
          try {
            if (hint) addHint(hint.resourceId, hint.ownerReceiptId, hint.nativeOperationId);
            else if (kind === 'acquisition' && completion?.ok && typeof completion.v?.ownerReceiptId === 'string' && rid !== null
              && !under(rid).some((r) => (r.state === 'acquired' || r.state === 'late-acquired') && r.ownerReceiptId === completion.v.ownerReceiptId)) addHint(rid, completion.v.ownerReceiptId);
          } catch { /* a hint failure never leaves the phase pending */ }
        }
        reject(timingError(code, { settled: completion !== undefined, cleanupAllowed: false }));
      };
      const endLate = (completion) => {
        token.terminal = true; retire(); clearAll();
        const err = timingError('group-timeout', { settled: true, cleanupAllowed: true });
        if (completion.ok && kind === 'cleanup') Object.assign(err, { lateFulfilled: true, lateValue: completion.v });
        if (completion.ok && kind === 'acquisition' && typeof onLate === 'function') {
          let q; try { q = Promise.resolve(onLate(completion.v)); } catch { q = Promise.resolve(); }
          q.catch(() => {}).then(() => reject(err));
        } else reject(err);
      };
      const inner = (completion, hint, fromTimer) => {
        const t = clk.sample();
        if (t === null) { endHard('clock-invalid', completion, undefined); return; }
        if (t >= G) { endHard('group-timeout', completion, hint); return; }
        if (t >= D) {
          if (!token.aborted) { abortOnce(); arm(G - t); }
          if (completion === undefined) return;
          if (completion.ok && kind === 'acquisition' && typeof onLate === 'function') {
            const t2 = clk.sample(); // resample immediately before transfer: if G crossed, fence instead
            if (t2 === null) { endHard('clock-invalid', completion, undefined); return; }
            if (t2 >= G) { endHard('group-timeout', completion, hint); return; }
          }
          endLate(completion);
          return;
        }
        if (completion !== undefined) { token.terminal = true; retire(); clearAll(); if (completion.ok) resolve(completion.v); else reject(completion.e); return; }
        if (fromTimer) arm(D - t); // an early timer re-arms only to the original absolute boundary
      };
      token.observe = (completion, hint, fromTimer) => {
        if (token.terminal) return;
        try { inner(completion, hint, fromTimer); } catch {
          if (!token.terminal) { token.terminal = true; retire(); clearAll(); if (rid !== null) fenced.add(rid); abortOnce(); reject(timingError('group-timeout', { settled: completion !== undefined, cleanupAllowed: false })); }
        }
      };
      if (rid !== null) active.set(rid, token);
      arm(D - t0); // armed before invocation
      let p;
      try { p = Promise.resolve(phaseContext.run(token, () => fn(ctl))); } catch (e) { p = Promise.reject(e); }
      p.then((v) => token.observe({ ok: true, v }, undefined, false), (e) => token.observe({ ok: false, e }, undefined, false));
    });
    const isUnsettled = (e) => (e?.code === 'group-timeout' || e?.code === 'clock-invalid') && e.settled === false;
    /** Destructive owner release/close is allowed only after normal settled failure or settled timeout with cleanupAllowed on an unfenced prefix with a valid clock. */
    const cleanupPermitted = (e, rid) => {
      if (clk.isInvalid() || (rid !== null && fenced.has(rid))) return false;
      if (!e) return true;
      if (e.code === 'clock-invalid') return false;
      if (e.code === 'group-timeout') return e.settled === true && e.cleanupAllowed === true;
      return true;
    };
    const failCode = (e, fallback) => (e?.code === 'group-timeout' ? 'group-timeout' : e?.code === 'clock-invalid' ? 'clock-invalid' : fallback);

    // Late acquisition is never claimed as cleanup from a detached callback. Within grace the already-published exact owner ID is
    // reused (no parent alias, no duplicate lifecycle event); only a genuinely first exact acknowledgment of an existing intent is
    // journaled late-acquired. The owner-receipt release/close then runs as a fresh runner-granted bounded cleanup phase.
    const lateCleanup = (rid, kind, group, releaseMs, method) => async (value) => {
      const id = typeof value?.ownerReceiptId === 'string' && RECEIPT_ID.test(value.ownerReceiptId) ? value.ownerReceiptId : null;
      const rows = under(rid);
      const acked = rows.filter((r) => r.state === 'acquired' || r.state === 'late-acquired');
      let owned = false;
      if (id !== null) {
        if (acked.some((r) => r.ownerReceiptId === id)) owned = true;
        else if (acked.length === 0) {
          const intents = rows.filter((r) => r.state === 'intent');
          const target = intents.length === 1 ? intents[0] : (intents.filter((r) => r.kind === 'postgres-docker').length === 1 ? intents.find((r) => r.kind === 'postgres-docker') : null);
          if (target) { target.state = 'late-acquired'; target.ownerReceiptId = id; note('late-acquired', { resourceId: target.resourceId, group: target.group, ownerReceiptId: id }); owned = true; }
        }
      }
      if (!owned) { ambiguous = true; return; } // contradictory or missing ownership: retain unresolved custody, no removal
      let ok = false;
      if (typeof value?.[method] === 'function') {
        try { ok = (await bounded((ctl) => value[method](ctl), releaseMs, { rid, kind: 'cleanup' })) !== false; } catch (e) {
          ok = false;
          if (isUnsettled(e)) unsettled = true;
          if (e?.code === 'group-timeout' && e.lateFulfilled === true && (method === 'release' ? e.lateValue === true : true)) ok = true;
        }
      }
      finishRows(rid, ok, 'late-acquired-cleanup');
      if (!ok) ambiguous = true;
    };

    note('admitted', { sourceSha: input.sourceSha, scope });
    const deferred = []; // native group results are journaled after close so a cleanup failure cannot contradict them

    // ---------------------------------------------------------------- SQL groups (sequential owned fixture segments)
    // The runner owns acquisition, deadlines, disposal and journaling. One PostgreSQL fixture is active at a time. A segment may
    // hand only plain immutable comparison evidence to a later segment of the same group.
    for (const c of sqlCases) {
      if (halt || sqlStopped || journalFailed) break;
      let execLeft = SQL_RUN_MS; // cumulative execution allowance per public group (setup/release excluded)
      if (remaining() < segmentWorstMs(execLeft)) { halt = timeHalt(); break; }
      if (!note('group-start', { id: c.id })) break; // no journal record, no acquisition
      const segs = []; let groupStatus = 'PASS'; let groupCode = null; let evidence = Object.freeze({});
      for (const seg of c.segments) {
        if (halt || journalFailed) { if (groupStatus === 'PASS') { groupStatus = 'NOT RUN'; groupCode = halt ?? 'journal-write-failed'; } break; }
        if (execLeft <= 0) { groupStatus = 'NOT RUN'; groupCode = 'ceiling-insufficient'; break; } // cumulative group execution consumed: never mint time
        if (remaining() < segmentWorstMs(execLeft)) { halt = timeHalt(); groupStatus = 'NOT RUN'; groupCode = halt; break; }
        const rid = segmentRid(c.id, seg.id);
        if (!note('segment-start', { group: c.id, id: seg.id })) { groupStatus = 'NOT RUN'; groupCode = 'journal-write-failed'; break; }
        let fx = null; let status = 'PASS'; let code = null; let caseSettled = true; let facts = null; let evidenceDigest = null;
        try {
          fx = await bounded((ctl) => deps.fixtures.acquireSql(admission, { ...ctl, journal: facade(rid, 'sql-fixture', c.id), segment: { group: c.id, id: seg.id } }), SQL_SETUP_MS, { rid, kind: 'acquisition', onLate: lateCleanup(rid, 'sql-fixture', c.id, SQL_RELEASE_MS, 'release') });
        } catch (e) {
          status = 'FAIL'; code = failCode(e, 'setup-failed');
          if (isUnsettled(e)) { unsettled = true; ambiguous = true; }
          settleUnresolved(rid);
          if (under(rid).some((r) => r.state === 'unresolved' || r.state === 'unresolved-intent')) ambiguous = true;
          sqlStopped = true; halt = clk.isInvalid() ? 'clock-invalid' : (ambiguous || unsettled ? 'prior-group-unresolved' : 'setup-failed');
        }
        if (fx) {
          const t0 = clk.sample();
          let caseErr = null;
          try {
            const out = await bounded((ctl) => { fx.attach?.(ctl); return seg.run(fx, ctl, evidence); }, execLeft, { rid, kind: 'case' });
            if (out !== undefined) {
              const plain = plainEvidence(out);
              evidence = plainEvidence({ ...evidence, [seg.id]: plain });
              facts = sanitizeFacts(plain);
              evidenceDigest = createHash('sha256').update(JSON.stringify(plain)).digest('hex');
            }
          } catch (e) { caseErr = e; status = 'FAIL'; code = staticCode(e); if (isUnsettled(e)) { unsettled = true; caseSettled = false; } }
          const t1 = clk.sample();
          execLeft = t0 === null || t1 === null ? 0 : Math.max(0, execLeft - (t1 - t0));
          let released = false; let releaseLate = false;
          const mayRelease = cleanupPermitted(caseErr, rid);
          if (mayRelease && typeof fx.release === 'function') {
            try { released = (await bounded((ctl) => fx.release(ctl), SQL_RELEASE_MS, { rid, kind: 'cleanup' })) === true; } catch (e) {
              released = false; if (isUnsettled(e)) unsettled = true;
              if (e?.code === 'group-timeout' && e.lateFulfilled === true && e.lateValue === true) { released = true; releaseLate = true; } // confirmed owner disposition, never qualifies
            }
          }
          finishRows(rid, released, !mayRelease ? 'release-withheld-unsettled' : releaseLate ? 'owner-receipt-release-late' : 'owner-receipt-release');
          if (releaseLate) { status = 'FAIL'; code = 'group-timeout'; }
          if (!released) { status = 'FAIL'; ambiguous = true; if (caseSettled && code !== 'group-timeout' && code !== 'clock-invalid') code = 'cleanup-ambiguous'; }
          if (status === 'FAIL') sqlStopped = true;
          if (unsettled || ambiguous) halt = 'prior-group-unresolved';
          if (clk.isInvalid()) { halt = 'clock-invalid'; sqlStopped = true; if (status === 'PASS') { status = 'FAIL'; code = 'clock-invalid'; } }
        }
        segs.push({ id: seg.id, status, code });
        note('segment-result', { group: c.id, id: seg.id, status, code, ...(facts !== null ? { facts, evidenceDigest } : {}) });
        if (status !== 'PASS') { groupStatus = 'FAIL'; groupCode = code; break; }
      }
      if (groupStatus === 'NOT RUN') {
        // Explicitly journaled partially (or not) executed group: never PASS.
        mark(c.id, 'NOT RUN', groupCode);
        note('group-result', { id: c.id, status: 'NOT RUN', code: groupCode, segments: segs.map((x) => x.id) });
      } else {
        mark(c.id, groupStatus, groupCode);
        note('group-result', { id: c.id, status: groupStatus, code: groupCode, segments: segs.map((x) => x.id) });
      }
    }

    // ---------------------------------------------------------------- native groups (own composed fixture)
    if (wantNative && !halt && !sqlStopped && !journalFailed) { // a failed SQL group stops every later group; native stays available via --scope native
      const rid = 'native';
      if (remaining() < NATIVE_SETUP_MS + SETTLE_GRACE_MS + NATIVE_RUN_MS + SETTLE_GRACE_MS) halt = timeHalt();
      else if (note('native-acquire', { id: rid })) { // journaled before acquisition; a failed append prevents acquisition
        let fx = null;
        try {
          fx = await bounded((ctl) => deps.fixtures.acquireNative(admission, { ...ctl, journal: facade(rid, 'native-fixture', 'native') }), NATIVE_SETUP_MS, { rid, kind: 'acquisition', onLate: lateCleanup(rid, 'native-fixture', 'native', NATIVE_CLOSE_MS, 'close') });
        } catch (e) {
          if (isUnsettled(e)) { unsettled = true; ambiguous = true; }
          settleUnresolved(rid);
          if (under(rid).some((r) => r.state === 'unresolved' || r.state === 'unresolved-intent')) ambiguous = true;
          const setupCode = e?.code === 'clock-invalid' ? 'clock-invalid' : 'setup-failed';
          for (const c of nativeCases) { note('group-start', { id: c.id }); mark(c.id, 'FAIL', setupCode); note('group-result', { id: c.id, status: 'FAIL', code: setupCode }); }
          halt = clk.isInvalid() ? 'clock-invalid' : (ambiguous ? 'prior-group-unresolved' : 'setup-failed');
        }
        if (fx) {
          let closeAllowed = true; // a native case that may still perform effects (or lost its fence): the composed fixture is NOT destructively closed
          for (const c of nativeCases) {
            if (halt || nativeStopped || journalFailed) break;
            const bound = nativeGroupBoundMs(c.id);
            if (remaining() < bound + SETTLE_GRACE_MS) { halt = timeHalt(); break; }
            note('group-start', { id: c.id });
            let status = 'PASS'; let code = null;
            try { await bounded((ctl) => { fx.attach?.(ctl); return c.run(fx, ctl); }, bound, { rid, kind: 'case' }); } catch (e) {
              status = 'FAIL'; code = staticCode(e);
              if (isUnsettled(e)) unsettled = true;
              if (!cleanupPermitted(e, rid)) { closeAllowed = false; halt = 'prior-group-unresolved'; }
            }
            if (clk.isInvalid()) { halt = 'clock-invalid'; closeAllowed = false; if (status === 'PASS') { status = 'FAIL'; code = 'clock-invalid'; } }
            // A failed group may leave unresolved exposure on the shared fixture: never reuse it.
            if (status === 'FAIL') nativeStopped = true;
            mark(c.id, status, code);
            deferred.push({ id: c.id });
          }
          let closed = false; let closeLate = false;
          if (typeof fx.close === 'function' && closeAllowed && cleanupPermitted(null, rid)) {
            try { await bounded((ctl) => fx.close(ctl), NATIVE_CLOSE_MS, { rid, kind: 'cleanup' }); closed = true; } catch (e) {
              if (isUnsettled(e)) unsettled = true;
              if (e?.code === 'group-timeout' && e.lateFulfilled === true) { closed = true; closeLate = true; } // confirmed owner disposition, never qualifies
            }
          }
          finishRows(rid, closed, closeLate ? 'native-close-late' : 'native-close');
          if (typeof fx.nativeCustody === 'function') { let nc = null; try { nc = fx.nativeCustody(); } catch { nc = null; } if (nc) note('native-custody', { file: nc.file ?? null, finalHash: nc.finalHash ?? null, closed }); } // absence/mismatch is caught by the PASS-path correspondence
          if (closeLate) for (const d of deferred) if (result.cases.find((r) => r.id === d.id).status === 'PASS') mark(d.id, 'FAIL', 'group-timeout');
          if (!closed) {
            ambiguous = true;
            for (const d of deferred) if (result.cases.find((r) => r.id === d.id).status === 'PASS') mark(d.id, 'FAIL', 'cleanup-ambiguous');
          }
          for (const d of deferred) { const r = result.cases.find((x) => x.id === d.id); note('group-result', { id: d.id, status: r.status, code: r.code ?? null }); }
          if (unsettled) halt = 'prior-group-unresolved';
          if (clk.isInvalid()) halt = 'clock-invalid';
        }
      }
    }

    // ---------------------------------------------------------------- resolve leftovers, seal, finalize (no detached work remains)
    for (const r of custody.values()) if (r.state === 'intent' || r.state === 'acquired' || r.state === 'late-acquired') settleUnresolved(r.resourceId);
    for (const r of custody.values()) {
      if (r.state === 'unresolved' || r.state === 'unresolved-intent') { ambiguous = true; result.owned.push({ resourceId: r.resourceId, kind: r.kind, group: r.group, state: r.state, ownerReceiptId: r.ownerReceiptId }); }
    }
    if (disposalFailed) ambiguous = true;
    for (const rid of active.keys()) fenced.add(rid);
    sealed = true; // immutable custody/hints from here: obsolete callbacks can no longer reach the journal or the snapshot
    result.custody = [...custody.values()].filter((r) => r.state !== 'none').map((r) => ({ ...r }));
    result.lateObservations = lateObservations.map((h) => ({ ...h }));
    result.unrun = result.cases.filter((c) => c.status === 'NOT RUN').map((c) => c.id);
    const counts = { pass: result.cases.filter((c) => c.status === 'PASS').length, fail: result.cases.filter((c) => c.status === 'FAIL').length, notRun: result.unrun.length };
    const tFinal = clk.sample();
    result.elapsedMs = tFinal === null ? null : Math.ceil(tFinal - start);
    note('final', { sourceSha: input.sourceSha, scope, unrun: result.unrun, owned: result.owned, counts, ambiguous, elapsedMs: result.elapsedMs, lateObservations: result.lateObservations });
    let receipt = null;
    try { receipt = await journal.close(); } catch { receipt = null; }
    const receiptOk = !journalFailed && receipt !== null && typeof receipt === 'object' && receipt.ok === true && Number.isInteger(receipt.records) && receipt.records > 0 && HEX64.test(String(receipt.lastHash ?? ''));
    result.journal = { path: typeof journal.path === 'string' ? journal.path : null, records: receipt?.records ?? null, lastHash: receipt?.lastHash ?? null };

    const anyFail = result.cases.some((c) => c.status === 'FAIL');
    if (journalFailed) { result.verdict = 'FAIL'; result.code = 'journal-write-failed'; }
    else if (clk.isInvalid()) { result.verdict = 'FAIL'; result.code = 'clock-invalid'; }
    else if (ambiguous) { result.verdict = 'FAIL'; result.code = 'cleanup-ambiguous'; }
    else if (anyFail) { result.verdict = 'FAIL'; result.code = halt ?? null; }
    else if (result.elapsedMs >= SUITE_CEILING_MS) { result.verdict = 'FAIL'; result.code = 'ceiling-exceeded'; }
    else if (result.unrun.length > 0) { result.verdict = 'NOT RUN'; result.code = halt ?? 'ceiling-insufficient'; }
    else if (!receiptOk) { result.verdict = 'FAIL'; result.code = 'receipt-missing'; }
    else {
      let ok = false;
      try { ok = typeof result.journal.path === 'string' && (await verifyCorrespondence(result, result.journal.path, receipt))?.ok === true; } catch { ok = false; }
      if (!ok) { result.verdict = 'FAIL'; result.code = 'journal-correspondence-failed'; }
      else result.verdict = scope === 'all' ? 'PASS' : 'PARTIAL';
    }
    // Recheck after journal close and correspondence: finalization itself consumes the ceiling. Actual rows/owned state are retained.
    const tEnd = clk.sample();
    result.finishedElapsedMs = tEnd === null ? null : Math.ceil(tEnd - start);
    if (result.verdict !== 'FAIL' && result.verdict !== 'REFUSED') {
      if (tEnd === null) { result.verdict = 'FAIL'; result.code = 'clock-invalid'; }
      else if (result.finishedElapsedMs >= SUITE_CEILING_MS) { result.verdict = 'FAIL'; result.code = 'ceiling-exceeded'; }
    }
    return result;
  }

  return Object.freeze({ run });
}

// ---------------------------------------------------------------------------------------------------------
// Live wiring: only reachable from main() (never at import). Not exercised by source proof.
// ---------------------------------------------------------------------------------------------------------
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));

/**
 * Bounded command adapter; arguments are never echoed. Default shape is sanitized. Internal opts `{timeoutMs,input,rich}`: the timeout is
 * clamped to <=60000 (never 0/unbounded; a non-positive request is skipped, no spawn); rich returns the platform-owner result
 * `{ok,status,stdout,stderr,timedOut,missing}` for owned command adapters only (raw stderr is never journaled).
 */
export function createCommandAdapter(spawn = spawnSync) {
  return (command, args = [], opts = {}) => {
    const rich = opts?.rich === true;
    let timeout = COMMAND_TIMEOUT_MS;
    if (opts?.timeoutMs !== undefined) {
      if (typeof opts.timeoutMs !== 'number' || !Number.isFinite(opts.timeoutMs) || !(opts.timeoutMs >= 1)) {
        return rich ? { ok: false, status: null, stdout: '', stderr: 'command-skipped', timedOut: true, missing: false, skipped: true } : { ok: false, stdout: '', stderr: 'command-failed' };
      }
      timeout = Math.min(COMMAND_TIMEOUT_MS, Math.floor(opts.timeoutMs));
    }
    try {
      const r = spawn(command, args, { encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: COMMAND_MAX_BUFFER, shell: false, stdio: [opts?.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...(opts?.input === undefined ? {} : { input: opts.input }) });
      if (!rich) return { ok: r.status === 0 && !r.error, stdout: String(r.stdout ?? ''), stderr: r.status === 0 ? '' : 'command-failed' };
      const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM' || r.signal === 'SIGKILL';
      const missing = r.error?.code === 'ENOENT';
      const status = typeof r.status === 'number' ? r.status : null;
      return { ok: !timedOut && !missing && !r.error && status === 0, status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), timedOut, missing };
    } catch { return rich ? { ok: false, status: null, stdout: '', stderr: 'command-failed', timedOut: false, missing: false, error: true } : { ok: false, stdout: '', stderr: 'command-failed' }; }
  };
}

/**
 * Live dependency composition. `seams` (tests only; default none) substitutes the command adapter and the module resolvers so the
 * real composition (context keys, ordered teardown, journal facade, shared disposal registry) can be driven with functional fakes.
 */
export function liveDeps(args, env, seams = {}) {
  const cmd = seams.cmd ?? createCommandAdapter();
  const gitOut = (a) => { const r = cmd('git', ['-C', ROOT, ...a]); if (!r.ok) throw fail('source-unverifiable'); return r.stdout.trim(); };
  const lazy = seams.lazy ?? ((rel) => import(new URL(rel, import.meta.url).href));
  const pkg = seams.pkg ?? ((name) => import(name));
  const fetchCounter = (() => { let n = 0; return { post: async () => { n += 1; }, count: () => n }; })();
  let attempt = 0;
  // ctl = {signal, deadlineMs, journal}; the fixture checks the signal at every step (ctx.checkpoint) and journals resource lifecycle.
  const acquireSql = async (admission, ctl = {}, shared = {}) => {
    const { createFixtureDb } = await lazy('./fixture-db.mjs');
    const pgModule = await pkg('pg');
    const { Client, Pool } = pgModule.default ?? pgModule;
    const db = await pkg('@offscreen/db');
    const migrate = await pkg('@offscreen/db/migrate');
    return createFixtureDb(admission, {
      run: cmd, Client, Pool, custodyDir: admission.custodyDir, sourceSha: admission.sourceSha,
      migrationsDir: join(ROOT, 'packages/foundation/db/migrations'), createDatabase: db.createDatabase, applyMigrations: migrate.applyMigrations, env,
      signal: ctl.signal ?? null, deadlineMs: ctl.deadlineMs ?? null,
      now: ctl.now ?? null, cleanupDeadlineMs: ctl.cleanupDeadlineMs ?? null, owns: ctl.owns ?? null,
      journal: ctl.journal?.child ? ctl.journal.child('postgres') : ctl.journal, registry: shared.registry,
    });
  };
  return {
    git: { head: () => gitOut(['rev-parse', 'HEAD']), clean: () => gitOut(['status', '--porcelain']) === '' },
    fs: { lstat: (p) => lstatSync(p), uid: () => process.getuid?.() },
    target: {
      nativeAddress: () => NATIVE_ADDRESS,
      // Preflight/admission: no phase exists yet, so the rich command keeps the platform 15 s default; a supplied phase control clamps it.
      devTarget: async (ctl) => {
        const run = ctl && typeof ctl === 'object'
          ? createPhaseCommand(cmd, () => ctl, { defaultTimeoutMs: NATIVE_COMMAND_DEFAULT_MS })
          : (command, a = [], o = {}) => cmd(command, a, { timeoutMs: NATIVE_COMMAND_DEFAULT_MS, ...o, rich: true });
        return (await lazy('../../../../../infra/platform/common/commands.mjs')).assertPlatformTarget('dev', { run });
      },
    },
    clock: { now: () => performance.now() },
    timer: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h) },
    openJournal: async ({ custodyDir, sourceSha }) => {
      const { openResourceJournal } = await lazy('./fixture-db.mjs');
      const runId = randomBytes(8).toString('hex');
      const j = openResourceJournal(custodyDir, `${sourceSha.slice(0, 12)}-${runId}.ndjson`);
      return { path: j.path, runId, append: (e) => j.append(e), close: () => j.close() };
    },
    createSqlCases: async () => {
      const { createSqlCases } = await lazy('./sql-cases.mjs');
      const { createSqlHarness } = await lazy('./fixture-db.mjs');
      return createSqlCases({ harness: createSqlHarness({ fetchCounter }) });
    },
    createNativeCases: async () => (await lazy('./native-cases.mjs')).createNativeCases({}),
    fixtures: {
      acquireSql: (admission, ctl) => acquireSql(admission, ctl),
      acquireNative: async (admission, ctl = {}) => {
        const nativeCases = await lazy('./native-cases.mjs');
        const infra = await lazy('../../../../../infra/verification/smoke/temporal/qualify.mjs');
        const { createSqlHarness, createDisposalRegistry } = await lazy('./fixture-db.mjs');
        // IF-E1-22 3: the WHOLE phase control governs outer setup, the SQL fixture, the namespace owner commands and every native effect.
        const mkControl = (c) => ({ signal: c?.signal ?? null, deadlineMs: c?.deadlineMs ?? null, now: c?.now ?? null, cleanupDeadlineMs: c?.cleanupDeadlineMs ?? null, owns: c?.owns ?? null });
        let control = mkControl(ctl);
        let cleanupActive = null; // the fresh bounded cleanup control while teardown runs (custody/owner effects originate there)
        const isBounded = (c) => c !== null && (c.deadlineMs !== null || typeof c.owns === 'function');
        const checkpoint = () => { checkDeadline(control); };
        const remainingMs = () => remainingDeadlineMs(control);
        const phaseRun = createPhaseCommand(cmd, () => control, { defaultTimeoutMs: NATIVE_COMMAND_DEFAULT_MS });
        // Native custody appends are guarded by the ORIGINATING phase's ownership (cleanup control while closing): an obsolete/fenced
        // phase writes nothing. An acknowledged result inside [D,G) is still recorded (ownership, not the deadline, gates the append).
        const originOwns = () => { const c = cleanupActive ?? control; return typeof c.owns !== 'function' || c.owns() === true; };
        // One disposal registry for the SQL fixture, harness, Temporal host/worker/client and owned Runs.
        const registry = createDisposalRegistry({ journal: ctl.journal ?? null });
        // Fresh SQL fixture dedicated to the native group (its own journal intent/ack events); never a reused fixture.
        const sql = await acquireSql(admission, { ...ctl, journal: ctl.journal?.child ? ctl.journal.child('sql') : ctl.journal }, { registry });
        attempt += 1;
        const attemptId = `${Date.now().toString(16)}${attempt}`;
        const custodyPath = join(admission.custodyDir, `native-custody-${attemptId}.jsonl`);
        let journal = null; let native = null; let harness = null; let finalHash = null;
        const closeCustody = () => {
          if (journal === null) return;
          try { journal.close(); } catch { /* retained file stays as written */ }
          try { finalHash = createHash('sha256').update(readFileSync(custodyPath)).digest('hex'); } catch { finalHash = null; }
          journal = null;
        };
        const cleanupControl = (given) => {
          if (given !== undefined && given !== null) return given;
          return isBounded(control) ? deriveCleanupControl(control, NATIVE_CLOSE_MS).control : null;
        };
        // Ordered close: registry (harness -> owned Runs -> worker -> host/client -> SQL handles), custody journal, then SQL owner-receipt release.
        // A failed/withheld native or registry disposal never starts the destructive SQL release.
        const teardown = async (cc) => {
          const outcomes = { native: 'absent', registry: 'absent', sql: 'absent' };
          cleanupActive = cc;
          try {
            try { if (native) { await native.close(cc ?? undefined); outcomes.native = 'closed'; } } catch { outcomes.native = 'failed'; }
            try { await registry.disposeAll(cc ?? undefined); outcomes.registry = registry.failed ? 'failed' : 'disposed'; } catch { outcomes.registry = 'failed'; }
            closeCustody();
            if (outcomes.native === 'failed' || outcomes.registry === 'failed') outcomes.sql = 'withheld';
            else { try { outcomes.sql = (await sql.release(cc ?? undefined)) === true ? 'released' : 'failed'; } catch { outcomes.sql = 'failed'; } }
          } finally { cleanupActive = null; }
          return outcomes;
        };
        const failedOutcome = (o) => o.native === 'failed' || o.registry === 'failed' || o.sql === 'failed' || o.sql === 'withheld';
        try {
          checkpoint();
          journal = infra.openCustodyJournal({ path: custodyPath, sourceSha: admission.sourceSha, attemptId });
          native = await nativeCases.createNativeFixture({
            address: admission.address, attemptId,
            recordCustody: (row) => { if (journal === null || !originOwns()) return undefined; return journal.append(row); },
            journal: ctl.journal?.child ? ctl.journal.child('namespace') : null, registry,
            signal: ctl.signal ?? null, deadlineMs: ctl.deadlineMs ?? null, now: ctl.now ?? null, cleanupDeadlineMs: ctl.cleanupDeadlineMs ?? null, owns: ctl.owns ?? null,
            run: phaseRun,
          });
          checkpoint();
          const fake = nativeCases.createFakeProvider({ checkpoint });
          const adapters = await nativeCases.createNativeCustodyAdapters(native);
          checkpoint();
          harness = await createSqlHarness({ fetchCounter: { post: async () => {}, count: () => fake.count() }, native: adapters })(sql);
          checkpoint();
          const workerModule = await pkg('@temporalio/worker');
          let closeP = null;
          return Object.freeze({
            native, sql, harness, fake, workerModule, ownerReceiptId: sql.ownerReceiptId ?? null,
            checkpoint, remainingMs,
            // The whole control (not only the signal) replaces the phase control for outer, SQL and native effects.
            attach: (next = {}) => { control = mkControl(next); sql.attach?.(next); native.attach?.(next); },
            nativeCustody: () => ({ file: basename(custodyPath), finalHash }),
            close: (given) => {
              if (closeP !== null) return closeP; // the actual outcome is memoized; a failed/withheld disposal is never later reported as success
              let cc;
              try { cc = cleanupControl(given); } catch { return Promise.reject(Object.assign(fail('cleanup-ambiguous'), { outcomes: { native: 'withheld', registry: 'withheld', sql: 'withheld' } })); }
              closeP = (async () => {
                const outcomes = await teardown(cc);
                if (failedOutcome(outcomes)) throw Object.assign(fail('cleanup-ambiguous'), { outcomes });
                return outcomes;
              })();
              return closeP;
            },
          });
        } catch (error) {
          // Setup failed: derive a capped fresh cleanup control (no authority => nothing destructive, exact custody retained).
          let cc; let outcomes;
          try { cc = cleanupControl(); outcomes = await teardown(cc); } catch { outcomes = { native: 'withheld', registry: 'withheld', sql: 'withheld' }; closeCustody(); }
          throw Object.assign(fail(staticCode(error, 'setup-failed')), { outcomes });
        }
      },
    },
  };
}

function summarize(result) {
  return JSON.stringify({
    verdict: result.verdict, code: result.code, scope: result.scope ?? null, sourceSha: result.sourceSha ?? null,
    cases: result.cases.map((c) => (c.code ? { id: c.id, status: c.status, code: c.code } : { id: c.id, status: c.status })),
    unrun: result.unrun, owned: result.owned, custody: result.custody ?? [], lateObservations: result.lateObservations ?? [],
    elapsedMs: result.elapsedMs ?? null, finishedElapsedMs: result.finishedElapsedMs ?? null, journal: result.journal ?? null,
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
  if (result.verdict === 'PARTIAL') return 3;
  return result.verdict === 'REFUSED' ? 2 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2), process.env));
}
