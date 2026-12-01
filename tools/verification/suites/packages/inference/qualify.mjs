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
/** The ONLY explicit segment blockers the runner consumes (never a generic override): a blocked segment is NOT RUN, never PASS. */
export const SEGMENT_BLOCKERS = Object.freeze(['P01-blocked']);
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
  'receipt-missing', 'prior-group-unresolved', 'aborted', 'journal-write-failed', 'journal-correspondence-failed', 'P01-blocked',
]);

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const GENESIS = '0'.repeat(64);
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
    for (const r of segResults.filter((x) => x.group === g && x.status === 'NOT RUN')) if (!SEGMENT_BLOCKERS.includes(r.code)) bad('segment-notrun-code-invalid');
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
    const result = { verdict: 'NOT RUN', code: null, sourceSha: HEX40.test(input?.sourceSha ?? '') ? input.sourceSha : null, scope: scopeOk ? scope : null, cases: [], unrun: [], owned: [], custody: [], journal: null };
    const mark = (id, status, code) => {
      const row = result.cases.find((c) => c.id === id);
      if (row) { row.status = status; if (code) row.code = code; else delete row.code; }
    };
    for (const id of all) result.cases.push({ id, status: 'NOT RUN' });
    const refuse = (code) => { result.verdict = 'REFUSED'; result.code = code; result.unrun = [...all]; return result; };

    if (!scopeOk || !HEX40.test(input?.sourceSha ?? '') || input?.live !== true || typeof input.custodyDir !== 'string' || !isAbsolute(input.custodyDir)) {
      return refuse('arguments-refused');
    }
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
    const facade = (rid, kind, group) => Object.freeze({
      append(rec) {
        const id = typeof rec?.resourceId === 'string' ? rec.resourceId : rid;
        const r = row(id, rec?.kind ?? kind, group);
        const acknowledged = r.state === 'acquired' || r.state === 'late-acquired';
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
      child: (name) => facade(`${rid}/${name}`, name, group),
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

    const start = deps.clock.now();
    const remaining = () => SUITE_CEILING_MS - (deps.clock.now() - start) - CLEANUP_RESERVE_MS;
    let halt = null; // static code that stops launching any further group
    let sqlStopped = false; let nativeStopped = false;
    let ambiguous = false; let unsettled = false;
    const latePending = [];

    /**
     * Cooperative bound: fn receives {signal, deadlineMs}. At the deadline the signal is aborted, then a settle grace
     * (SETTLE_GRACE_MS) waits for the underlying promise. Rejects group-timeout {settled: boolean}. A value that arrives after
     * the deadline is handed to onLate (late-acquisition cleanup); after the grace it is handled detached and tracked.
     */
    const bounded = (fn, ms, onLate) => new Promise((resolve, reject) => {
      const ac = new AbortController();
      const ctl = Object.freeze({ signal: ac.signal, deadlineMs: deps.clock.now() + ms });
      let state = 'running';
      const timers = [];
      const clearAll = () => { for (const h of timers) deps.timer.clear(h); };
      const timeoutErr = (settled) => Object.assign(fail('group-timeout'), { settled });
      const late = (v) => (typeof onLate === 'function' ? Promise.resolve().then(() => onLate(v)).catch(() => {}) : Promise.resolve());
      let p;
      try { p = Promise.resolve(fn(ctl)); } catch (e) { p = Promise.reject(e); }
      timers.push(deps.timer.set(() => {
        if (state !== 'running') return;
        state = 'aborting';
        ac.abort(fail('aborted'));
        timers.push(deps.timer.set(() => { if (state === 'aborting') { state = 'unsettled'; reject(timeoutErr(false)); } }, SETTLE_GRACE_MS));
      }, ms));
      p.then((v) => {
        if (state === 'running') { state = 'done'; clearAll(); resolve(v); }
        else if (state === 'aborting') { state = 'settled-late'; clearAll(); late(v).then(() => reject(timeoutErr(true))); }
        else if (state === 'unsettled') latePending.push(late(v));
      }, (e) => {
        if (state === 'running') { state = 'done'; clearAll(); reject(e); }
        else if (state === 'aborting') { state = 'settled-late'; clearAll(); reject(timeoutErr(true)); }
      });
    });
    const isUnsettled = (e) => e?.code === 'group-timeout' && e.settled === false;

    // Late acquisition is never claimed as cleanup from a detached callback: it is journaled late-acquired and cleaned only through
    // the fixture's owner-receipt release/close (bounded), with the true result recorded.
    const lateCleanup = (rid, kind, group, releaseMs, method) => async (value) => {
      const r = row(rid, kind, group); r.state = 'late-acquired'; r.ownerReceiptId = value?.ownerReceiptId ?? r.ownerReceiptId;
      note('late-acquired', { resourceId: rid, group, ownerReceiptId: r.ownerReceiptId });
      let ok = false;
      if (typeof value?.[method] === 'function') {
        try { ok = (await bounded((ctl) => value[method](ctl), releaseMs)) !== false; } catch { ok = false; }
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
      if (remaining() < segmentWorstMs(execLeft)) { halt = 'ceiling-insufficient'; break; }
      if (!note('group-start', { id: c.id })) break; // no journal record, no acquisition
      const segs = []; let groupStatus = 'PASS'; let groupCode = null; let evidence = Object.freeze({});
      for (const seg of c.segments) {
        if (halt || journalFailed) { if (groupStatus === 'PASS') { groupStatus = 'NOT RUN'; groupCode = halt ?? 'journal-write-failed'; } break; }
        if (remaining() < segmentWorstMs(execLeft)) { halt = 'ceiling-insufficient'; groupStatus = 'NOT RUN'; groupCode = 'ceiling-insufficient'; break; }
        const rid = segmentRid(c.id, seg.id);
        if (!note('segment-start', { group: c.id, id: seg.id })) { groupStatus = 'NOT RUN'; groupCode = 'journal-write-failed'; break; }
        let fx = null; let status = 'PASS'; let code = null; let caseSettled = true; let facts = null; let evidenceDigest = null; let blocker = null;
        try {
          fx = await bounded((ctl) => deps.fixtures.acquireSql(admission, { ...ctl, journal: facade(rid, 'sql-fixture', c.id), segment: { group: c.id, id: seg.id } }), SQL_SETUP_MS, lateCleanup(rid, 'sql-fixture', c.id, SQL_RELEASE_MS, 'release'));
        } catch (e) {
          status = 'FAIL'; code = e?.code === 'group-timeout' ? 'group-timeout' : 'setup-failed';
          if (isUnsettled(e)) { unsettled = true; ambiguous = true; }
          settleUnresolved(rid);
          if (under(rid).some((r) => r.state === 'unresolved' || r.state === 'unresolved-intent')) ambiguous = true;
          sqlStopped = true; halt = ambiguous || unsettled ? 'prior-group-unresolved' : 'setup-failed';
        }
        if (fx) {
          const t0 = deps.clock.now();
          try {
            const out = await bounded((ctl) => { fx.attach?.(ctl); return seg.run(fx, ctl, evidence); }, Math.max(1, execLeft));
            if (out !== undefined) {
              const plain = plainEvidence(out);
              evidence = plainEvidence({ ...evidence, [seg.id]: plain });
              facts = sanitizeFacts(plain);
              evidenceDigest = createHash('sha256').update(JSON.stringify(plain)).digest('hex');
              if (plain !== null && typeof plain === 'object' && 'blocker' in plain) {
                if (!SEGMENT_BLOCKERS.includes(plain.blocker)) throw fail('blocker-invalid');
                blocker = plain.blocker;
              }
            }
          } catch (e) { status = 'FAIL'; code = staticCode(e); if (isUnsettled(e)) { unsettled = true; caseSettled = false; } }
          execLeft = Math.max(0, execLeft - (deps.clock.now() - t0));
          let released = false;
          if (!caseSettled) {
            // The case may still perform effects: no destructive disposal. The exact owner receipt stays unresolved and we stop.
            released = false;
          } else if (typeof fx.release === 'function') {
            try { released = (await bounded((ctl) => fx.release(ctl), SQL_RELEASE_MS)) === true; } catch (e) { released = false; if (isUnsettled(e)) unsettled = true; }
          }
          finishRows(rid, released, caseSettled ? 'owner-receipt-release' : 'release-withheld-unsettled');
          if (!released) { status = 'FAIL'; code = caseSettled ? 'cleanup-ambiguous' : code; ambiguous = true; }
          if (status === 'FAIL') sqlStopped = true;
          if (unsettled || ambiguous) halt = 'prior-group-unresolved';
        }
        if (blocker !== null && status === 'PASS') { status = 'NOT RUN'; code = blocker; } // explicit blocker: never segment/group PASS
        segs.push({ id: seg.id, status, code });
        note('segment-result', { group: c.id, id: seg.id, status, code, ...(facts !== null ? { facts, evidenceDigest } : {}) });
        if (status === 'NOT RUN') { halt ??= code; groupStatus = 'NOT RUN'; groupCode = code; break; } // stop all subsequent qualification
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
      if (remaining() < NATIVE_SETUP_MS + SETTLE_GRACE_MS + NATIVE_RUN_MS + SETTLE_GRACE_MS) halt = 'ceiling-insufficient';
      else if (note('native-acquire', { id: rid })) { // journaled before acquisition; a failed append prevents acquisition
        let fx = null;
        try {
          fx = await bounded((ctl) => deps.fixtures.acquireNative(admission, { ...ctl, journal: facade(rid, 'native-fixture', 'native') }), NATIVE_SETUP_MS, lateCleanup(rid, 'native-fixture', 'native', NATIVE_CLOSE_MS, 'close'));
        } catch (e) {
          if (isUnsettled(e)) { unsettled = true; ambiguous = true; }
          settleUnresolved(rid);
          if (under(rid).some((r) => r.state === 'unresolved' || r.state === 'unresolved-intent')) ambiguous = true;
          for (const c of nativeCases) { note('group-start', { id: c.id }); mark(c.id, 'FAIL', 'setup-failed'); note('group-result', { id: c.id, status: 'FAIL', code: 'setup-failed' }); }
          halt = ambiguous ? 'prior-group-unresolved' : 'setup-failed';
        }
        if (fx) {
          let nativeUnsettled = false; // a native case that may still perform effects: the composed fixture is NOT destructively closed
          for (const c of nativeCases) {
            if (halt || nativeStopped || journalFailed) break;
            const bound = nativeGroupBoundMs(c.id);
            if (remaining() < bound + SETTLE_GRACE_MS) { halt = 'ceiling-insufficient'; break; }
            note('group-start', { id: c.id });
            let status = 'PASS'; let code = null;
            try { await bounded((ctl) => { fx.attach?.(ctl); return c.run(fx, ctl); }, bound); } catch (e) {
              status = 'FAIL'; code = staticCode(e);
              if (isUnsettled(e)) { unsettled = true; nativeUnsettled = true; halt = 'prior-group-unresolved'; }
            }
            // A failed group may leave unresolved exposure on the shared fixture: never reuse it.
            if (status === 'FAIL') nativeStopped = true;
            mark(c.id, status, code);
            deferred.push({ id: c.id });
          }
          let closed = false;
          if (typeof fx.close === 'function' && !nativeUnsettled) {
            try { await bounded((ctl) => fx.close(ctl), NATIVE_CLOSE_MS); closed = true; } catch (e) { if (isUnsettled(e)) unsettled = true; }
          }
          finishRows(rid, closed, 'native-close');
          if (typeof fx.nativeCustody === 'function') { let nc = null; try { nc = fx.nativeCustody(); } catch { nc = null; } if (nc) note('native-custody', { file: nc.file ?? null, finalHash: nc.finalHash ?? null, closed }); } // absence/mismatch is caught by the PASS-path correspondence
          if (!closed) {
            ambiguous = true;
            for (const d of deferred) if (result.cases.find((r) => r.id === d.id).status === 'PASS') mark(d.id, 'FAIL', 'cleanup-ambiguous');
          }
          for (const d of deferred) { const r = result.cases.find((x) => x.id === d.id); note('group-result', { id: d.id, status: r.status, code: r.code ?? null }); }
          if (unsettled) halt = 'prior-group-unresolved';
        }
      }
    }

    // ---------------------------------------------------------------- settle late work, resolve leftovers, finalize
    if (latePending.length > 0) {
      try { await bounded(() => Promise.allSettled(latePending), SETTLE_GRACE_MS); } catch { unsettled = true; ambiguous = true; }
    }
    for (const r of custody.values()) if (r.state === 'intent' || r.state === 'acquired' || r.state === 'late-acquired') settleUnresolved(r.resourceId);
    for (const r of custody.values()) {
      if (r.state === 'unresolved' || r.state === 'unresolved-intent') { ambiguous = true; result.owned.push({ resourceId: r.resourceId, kind: r.kind, group: r.group, state: r.state, ownerReceiptId: r.ownerReceiptId }); }
    }
    if (disposalFailed) ambiguous = true;
    result.custody = [...custody.values()].filter((r) => r.state !== 'none').map((r) => ({ ...r }));
    result.unrun = result.cases.filter((c) => c.status === 'NOT RUN').map((c) => c.id);
    const counts = { pass: result.cases.filter((c) => c.status === 'PASS').length, fail: result.cases.filter((c) => c.status === 'FAIL').length, notRun: result.unrun.length };
    note('final', { sourceSha: input.sourceSha, scope, unrun: result.unrun, owned: result.owned, counts, ambiguous });
    let receipt = null;
    try { receipt = await journal.close(); } catch { receipt = null; }
    const receiptOk = !journalFailed && receipt !== null && typeof receipt === 'object' && receipt.ok === true && Number.isInteger(receipt.records) && receipt.records > 0 && HEX64.test(String(receipt.lastHash ?? ''));
    result.journal = { path: typeof journal.path === 'string' ? journal.path : null, records: receipt?.records ?? null, lastHash: receipt?.lastHash ?? null };

    const anyFail = result.cases.some((c) => c.status === 'FAIL');
    if (journalFailed) { result.verdict = 'FAIL'; result.code = 'journal-write-failed'; }
    else if (ambiguous) { result.verdict = 'FAIL'; result.code = 'cleanup-ambiguous'; }
    else if (anyFail) { result.verdict = 'FAIL'; result.code = halt ?? null; }
    else if (result.unrun.length > 0) { result.verdict = 'NOT RUN'; result.code = halt ?? 'ceiling-insufficient'; }
    else if (!receiptOk) { result.verdict = 'FAIL'; result.code = 'receipt-missing'; }
    else {
      let ok = false;
      try { ok = typeof result.journal.path === 'string' && (await verifyCorrespondence(result, result.journal.path, receipt))?.ok === true; } catch { ok = false; }
      if (!ok) { result.verdict = 'FAIL'; result.code = 'journal-correspondence-failed'; }
      else result.verdict = scope === 'all' ? 'PASS' : 'PARTIAL';
    }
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
      migrationsDir: join(ROOT, 'packages/db/migrations'), createDatabase: db.createDatabase, applyMigrations: migrate.applyMigrations, env,
      signal: ctl.signal ?? null, deadlineMs: ctl.deadlineMs ?? null,
      journal: ctl.journal?.child ? ctl.journal.child('postgres') : ctl.journal, registry: shared.registry,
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
        const control = { signal: ctl.signal ?? null };
        const checkpoint = () => { if (control.signal?.aborted) throw fail('aborted'); };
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
        // Ordered close: registry (harness -> owned Runs -> worker -> host/client -> SQL handles), custody journal, then SQL owner-receipt release.
        const teardown = async () => {
          const outcomes = { native: 'absent', registry: 'absent', sql: 'absent' };
          try { if (native) { await native.close(); outcomes.native = 'closed'; } } catch { outcomes.native = 'failed'; }
          try { await registry.disposeAll(); outcomes.registry = registry.failed ? 'failed' : 'disposed'; } catch { outcomes.registry = 'failed'; }
          closeCustody();
          try { outcomes.sql = (await sql.release()) === true ? 'released' : 'failed'; } catch { outcomes.sql = 'failed'; }
          return outcomes;
        };
        try {
          checkpoint();
          journal = infra.openCustodyJournal({ path: custodyPath, sourceSha: admission.sourceSha, attemptId });
          native = await nativeCases.createNativeFixture({
            address: admission.address, recordCustody: (row) => journal.append(row), attemptId,
            journal: ctl.journal?.child ? ctl.journal.child('namespace') : null, registry, signal: ctl.signal ?? null,
          });
          checkpoint();
          const fake = nativeCases.createFakeProvider();
          const adapters = await nativeCases.createNativeCustodyAdapters(native);
          harness = await createSqlHarness({ fetchCounter: { post: async () => {}, count: () => fake.count() }, native: adapters })(sql);
          checkpoint();
          const workerModule = await pkg('@temporalio/worker');
          return Object.freeze({
            native, sql, harness, fake, workerModule, ownerReceiptId: sql.ownerReceiptId ?? null,
            checkpoint,
            attach: ({ signal = null } = {}) => { control.signal = signal; sql.attach?.({ signal }); native.attach?.({ signal }); },
            nativeCustody: () => ({ file: basename(custodyPath), finalHash }),
            close: async () => {
              const outcomes = await teardown();
              if (outcomes.native === 'failed' || outcomes.registry === 'failed' || outcomes.sql === 'failed') throw Object.assign(fail('cleanup-ambiguous'), { outcomes });
              return outcomes;
            },
          });
        } catch (error) {
          const outcomes = await teardown();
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
    unrun: result.unrun, owned: result.owned, custody: result.custody ?? [], journal: result.journal ?? null,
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
