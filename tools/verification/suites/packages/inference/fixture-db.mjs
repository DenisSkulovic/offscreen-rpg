// IF-E1-16 T02: disposable SQL fixture (construction only; inert on import).
// No dependency is loaded, connected or spawned at module evaluation.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  copyFileSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDeadline, deriveCleanupControl, remainingDeadlineMs, createPhaseCommand, createStrictCleanupCommand, skippedCommandResult, FIXTURE_CLEANUP_MS } from './deadline-control.mjs';

const require_ = createRequire(import.meta.url);
const cjs = (rel) => require_(fileURLToPath(new URL(rel, import.meta.url)));
const lazy = (rel) => {
  let m;
  return () => (m ??= cjs(rel));
};
const managedClient = lazy(
  '../../../../../packages/foundation/db/dist/src/connection/managed-client.js',
);
const executeMod = lazy(
  '../../../../../packages/foundation/db/dist/src/transaction/execute.js',
);
const legacyFacts = lazy(
  '../../../../../packages/commerce/usage-custody/dist/src/history/legacy-facts.js',
);
const legacyCutover = lazy(
  '../../../../../packages/commerce/usage-custody/dist/src/history/legacy-cutover.js',
);
const dockerPlan = () =>
  import(new URL('../../../resources/postgres/docker-plan.mjs', import.meta.url).href);
const docker = () =>
  import(new URL('../../../resources/postgres/docker.mjs', import.meta.url).href);

export const LEGACY_ADVISORY_LOCK_KEY = 714092631;
/** Explicit sufficient platform headroom for scenarios that are not about platform budgets (composite scenarios pass their contractual caps). */
export const PLATFORM_HEADROOM_MICROUSD = 10_000_000;
export const RUNTIME_ROLE = 'if_e1_runtime';
export const OPERATOR_ROLE = 'if_e1_operator';
/** Fixed valid UUID that no fixture ever inserts; inspectOperation on it must reach the business read and return invalid-binding. */
export const ABSENT_OPERATION_ID = '00000000-0000-4000-8000-0000000000e1';
const MIGRATION_TAG = 'inference_foundation_e1';

const ADMIN_POLICY = Object.freeze({
  name: 'database.transaction',
  workload: 'worker',
  isolation: 'read committed',
  readOnly: false,
  retry: 'none',
  timeoutMs: 10_000,
  statementTimeoutMs: 5_000,
  lockTimeoutMs: 2_000,
});

const fail = (code) => Object.assign(new Error(code), { code });

// ---- role grants (OPERATOR-QUALIFICATION-CONSTRUCTION 1.1) ----
const E1_TABLES = [
  'inference_paid_lane',
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
  'inference_grant_binding',
  'usage_budget_scope_current',
  'usage_budget_scope_revision',
];
/** Historical tables whose exact rows must survive migration, activation and cutover plants (same census as snapshotTx). */
const LEGACY_SNAPSHOT_TABLES = ['generation', 'storyteller_funding', 'storyteller_run', 'storyteller_operation', 'storyteller_attempt'];
const LEGACY_READ = [
  'storyteller_funding',
  'storyteller_run',
  'storyteller_operation',
  'storyteller_attempt',
  'storyteller_usage_allocation',
  'storyteller_current_platform_policy',
  'storyteller_current_owner_grant',
  'generation',
];
/** Identity relations: column-level SELECT only (story owner binding, user id); never table SELECT. */
const IDENTITY_SELECT = [['story', ['id', 'owner_id']], ['user', ['id']]];
const METRICS = ['requests', 'input_tokens', 'generated_tokens', 'background_jobs', 'microusd'];
const per = (p) => METRICS.map((m) => `${p}_${m}`);
const MUTABLE = {
  storyteller_funding: ['reserved_microusd', 'settled_microusd', 'stopped'],
  storyteller_run: ['reserved_microusd', 'settled_microusd', 'admitted_attempts'],
  inference_paid_lane: ['stopped', 'revision', 'updated_at'],
  inference_operation: [
    'state', 'revision', 'updated_at', 'admitted_attempts', 'dispatched_rounds',
    ...per('unallocated'), ...per('pending'), ...per('actual'),
    'close_receipt', 'close_hash', 'closed_at',
  ],
  inference_attempt: [
    'state', 'revision', 'updated_at', ...per('actual'), 'dispatch_at', 'settled_at',
    'dispatch_receipt', 'dispatch_hash', 'receipt', 'receipt_hash', 'result',
    'result_hash', 'partial_evidence', 'conflict_evidence', 'outcome', 'failure_code',
  ],
  inference_operation_window: [
    'unallocated_quantity', 'pending_quantity', 'actual_quantity', 'released_quantity', 'revision',
  ],
  inference_usage_allocation: ['actual_quantity', 'state', 'dispatch_at', 'settled_at'],
};
const RUNTIME_INSERT = [
  'storyteller_operation', 'storyteller_attempt', 'inference_operation', 'inference_attempt',
  'inference_operation_window', 'inference_usage_allocation', 'inference_generation_claim',
].filter((t) => !t.startsWith('storyteller_'));
const OPERATOR_INSERT = ['usage_budget_scope_revision', 'usage_budget_scope_current', 'inference_grant_binding'];

const qi = (n) => `"${String(n).replace(/"/g, '""')}"`;
const ql = (v) => `'${String(v).replace(/'/g, "''")}'`;

export function buildRoleGrantStatements({ database, runtimePassword, operatorPassword }) {
  const out = [];
  for (const [role, pw] of [[RUNTIME_ROLE, runtimePassword], [OPERATOR_ROLE, operatorPassword]]) {
    out.push(
      `CREATE ROLE ${qi(role)} LOGIN PASSWORD ${ql(pw)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`,
    );
  }
  out.push(`REVOKE ALL ON DATABASE ${qi(database)} FROM PUBLIC`);
  out.push('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  out.push('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC');
  for (const role of [RUNTIME_ROLE, OPERATOR_ROLE]) {
    out.push(`GRANT CONNECT ON DATABASE ${qi(database)} TO ${qi(role)}`);
    out.push(`GRANT USAGE ON SCHEMA public TO ${qi(role)}`);
    for (const t of [...E1_TABLES, ...LEGACY_READ]) out.push(`GRANT SELECT ON ${qi('public')}.${qi(t)} TO ${qi(role)}`);
    for (const [t, cols] of IDENTITY_SELECT) out.push(`GRANT SELECT (${cols.map(qi).join(', ')}) ON ${qi('public')}.${qi(t)} TO ${qi(role)}`);
    for (const t of ['storyteller_funding', 'storyteller_run', 'inference_paid_lane', 'inference_operation',
      'inference_attempt', 'inference_operation_window', 'inference_usage_allocation']) {
      out.push(`GRANT UPDATE (${MUTABLE[t].map(qi).join(', ')}) ON ${qi('public')}.${qi(t)} TO ${qi(role)}`);
    }
  }
  for (const t of RUNTIME_INSERT) out.push(`GRANT INSERT ON ${qi('public')}.${qi(t)} TO ${qi(RUNTIME_ROLE)}`);
  for (const t of OPERATOR_INSERT) out.push(`GRANT INSERT ON ${qi('public')}.${qi(t)} TO ${qi(OPERATOR_ROLE)}`);
  out.push(`GRANT UPDATE (${qi('revision')}) ON ${qi('public')}.${qi('usage_budget_scope_current')} TO ${qi(OPERATOR_ROLE)}`);
  return out;
}

/**
 * Stable definition ids across publications: a changed definition's version is incremented exactly once over the previously
 * published one; an unchanged definition is returned byte-identical (same object, same version). Pure.
 */
export function evolveScopeDefinitions(previous, definitions) {
  return definitions.map((d) => {
    const prior = (previous ?? []).find((p) => p.id === d.id);
    if (!prior) return d;
    const { version: _pv, ...priorBody } = prior; const { version: _dv, ...nextBody } = d;
    return JSON.stringify(priorBody) === JSON.stringify(nextBody) ? prior : { ...d, version: prior.version + 1 };
  });
}

/** Lane discipline: only proven-unused (reserved/unsent) or fully settled attempts may be closed to free the single paid lane. Pure. */
export function laneDisposition(attemptStates) {
  return attemptStates.every((st) => st === 'reserved' || st === 'unsent' || st === 'settled') ? 'release' : 'unresolved';
}

// ---- hardened 0600 exclusive append journal (sanitized public facts only; IF-E1-17 T05) ----
export const JOURNAL_GENESIS = '0'.repeat(64);
/**
 * O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW 0600 in the (already verified) custody dir; fstat uid/mode; fsync per record;
 * `seq` + `prevHash` chain where each hash is sha256 of the exact record line (without newline).
 * Any append failure is fatal for this journal (`journal-write-failed`). close() -> {ok, records, lastHash}.
 */
export function openResourceJournal(custodyDir, name = 'sql-resource-journal.ndjson', fsx = {}) {
  const open = fsx.openSync ?? openSync;
  const write = fsx.writeSync ?? writeSync;
  const sync = fsx.fsyncSync ?? fsyncSync;
  const closeFd = fsx.closeSync ?? closeSync;
  const path = join(custodyDir, name);
  let fd;
  try {
    fd = open(path, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
  } catch { throw fail('journal-create-failed'); }
  const st = (fsx.fstatSync ?? fstatSync)(fd);
  const uid = fsx.uid ?? process.getuid?.();
  if ((st.mode & 0o077) !== 0 || (uid !== undefined && st.uid !== uid)) {
    closeFd(fd);
    throw fail('journal-mode-refused');
  }
  let seq = 0; let prev = JOURNAL_GENESIS; let failed = false; let closed = false;
  return Object.freeze({
    path,
    append(event) {
      if (failed || closed) throw fail('journal-write-failed');
      try {
        const line = JSON.stringify({ ...event, seq, prevHash: prev, at: Date.now() });
        if (/password|secret|credential|connection/i.test(line)) throw fail('journal-secret-refused');
        const bytes = Buffer.from(`${line}\n`, 'utf8');
        let off = 0;
        while (off < bytes.length) off += write(fd, bytes, off, bytes.length - off);
        sync(fd);
        prev = createHash('sha256').update(line).digest('hex');
        seq += 1;
        return seq;
      } catch { failed = true; throw fail('journal-write-failed'); }
    },
    close() {
      if (!closed) { closed = true; try { closeFd(fd); } catch { failed = true; } }
      return { ok: !failed, records: seq, lastHash: prev };
    },
  });
}

/**
 * One disposal registry for every pool, client, managed database, recording proxy, Temporal host/worker/client and owned Run.
 * Each registers on creation; disposeAll() awaits each disposal (reverse creation order), reports every result and journals it.
 * A failed disposal is sticky (`failed`) and must be reported as cleanup-ambiguous, never PASS.
 */
export function createDisposalRegistry({ journal = null } = {}) {
  const entries = []; const results = []; let failed = false; let incomplete = false; let inflight = null;
  const drain = async (ctl) => {
    // Reverse creation order. Entries not yet started are RETAINED when authority expires (never launched, never silently dropped).
    while (entries.length > 0) {
      if (ctl !== undefined && ctl !== null) {
        try { checkDeadline(ctl); } catch {
          failed = true; incomplete = true;
          results.push({ kind: 'registry', label: 'pending-entries', ok: false, code: 'dispose-expired' });
          try { journal?.append({ event: 'resource-disposed', kind: 'registry', label: 'pending-entries', ok: false, code: 'dispose-expired' }); } catch { /* journal-only */ }
          return results.slice();
        }
      }
      const e = entries.pop();
      let ok = true; let code = null;
      try { await e.fn(ctl); } catch (err) { ok = false; failed = true; incomplete = true; code = typeof err?.code === 'string' && /^[a-z0-9-]{1,64}$/.test(err.code) ? err.code : 'dispose-failed'; }
      results.push({ kind: e.kind, label: e.label, ok, code });
      try { journal?.append({ event: 'resource-disposed', kind: e.kind, label: e.label, ok, code }); } catch { failed = true; /* journal-only: not an actual disposal failure */ }
    }
    return results.slice();
  };
  return Object.freeze({
    register(kind, label, fn) { if (typeof fn !== 'function') throw fail('adapter-missing'); entries.push({ kind, label, fn }); },
    /** One in-flight disposal at a time; an overlapping call shares the same promise (no overlap, no duplicate disposal). */
    disposeAll(ctl) { if (inflight !== null) return inflight; const p = drain(ctl).finally(() => { if (inflight === p) inflight = null; }); inflight = p; return p; },
    get failed() { return failed; },
    /** Actual handle disposal failed/refused/expired (distinct from a journal-only failure). */
    get incomplete() { return incomplete; },
    get pending() { return entries.length; },
    results: () => results.slice(),
  });
}
/** Register obj[method] as a disposal (memoized, so an in-case end plus registry disposal never double-ends). */
export function trackDisposable(registry, kind, label, obj, method) {
  if (typeof obj?.[method] !== 'function') return obj;
  const original = obj[method].bind(obj);
  let p = null;
  const once = () => (p ??= Promise.resolve().then(original));
  try { Object.defineProperty(obj, method, { value: once, configurable: true, writable: true }); } catch { /* frozen handle: registry still disposes once */ }
  registry?.register(kind, label, once);
  return obj;
}

// ---- migrations: copied historical prefix ----
export function copyHistoricalPrefix(migrationsDir, tmpRoot = tmpdir()) {
  const journal = JSON.parse(readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8'));
  const idx = journal.entries.findIndex((e) => String(e.tag).includes(MIGRATION_TAG));
  if (idx <= 0 || journal.entries.filter((e) => String(e.tag).includes(MIGRATION_TAG)).length !== 1) {
    throw fail('migration-journal-invalid');
  }
  const dest = mkdtempSync(join(tmpRoot, 'if-e1-prefix-'));
  mkdirSync(join(dest, 'meta'), { recursive: true });
  const prefix = journal.entries.slice(0, idx);
  for (const e of prefix) copyFileSync(join(migrationsDir, `${e.tag}.sql`), join(dest, `${e.tag}.sql`));
  writeFileSync(join(dest, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: prefix }), { mode: 0o600 });
  return { dir: dest, prefixTags: prefix.map((e) => e.tag), nextTag: journal.entries[idx].tag };
}

// ---- owned-object registry for admin-only transitions ----
const OWNED = new WeakSet();
export const isOwnedFixture = (o) => typeof o === 'object' && o !== null && OWNED.has(o);
const storytellerSchema = lazy('../../../../../packages/domain/story-persistence/dist/src/storyteller.js');
/** Module-private: exact admitted owned object -> frozen seed witness bound to DB/OID/run/source SHA. */
const WITNESS = new WeakMap();
const SEED_KEYS = ['userId', 'generationId', 'accountId', 'runId', 'attemptId', 'externalId'];
const isSeedWitness = (w) => typeof w === 'object' && w !== null && SEED_KEYS.every((k) => typeof w[k] === 'string' && w[k] !== '') && Number.isSafeInteger(w.dispatchAtMs);

/** Verifier checking the locked original rows against the INDEPENDENT seed witness; only the row digest is row-derived. */
export function createSeedWitnessVerifier(w, bind) {
  return (input) => {
    try {
      const F = HISTORICAL_FACT; const { attempt: a, generation: g, operation: o } = input.row;
      const ok = input.legacyAttemptId === w.attemptId && a.id === w.attemptId && a.generationId === w.generationId && g.id === w.generationId
        && g.ownerId === w.userId && g.attemptId === w.attemptId && g.state === 'succeeded'
        && o !== null && o.generationId === w.generationId && o.accountId === w.accountId && o.runId === w.runId && o.ownerId === w.userId
        && o.state === 'complete' && o.dispatchedRounds === 1 && o.consumedInputTokens === 2000 && o.consumedGeneratedTokens === 166 && BigInt(o.consumedMicrousd) === 400n
        && a.accountId === w.accountId && a.runId === w.runId && a.ownerId === w.userId && a.providerId === w.externalId && a.state === 'settled'
        && BigInt(a.chargedMicrousd) === BigInt(F.chargedMicrousd) && a.promptTokens === F.promptTokens && a.completionTokens === F.completionTokens && a.totalTokens === F.totalTokens
        && a.requestedModel === F.model && a.requestedProvider === F.provider && a.policy?.routeId === F.routeId && a.purpose === 'writer-mission.v1'
        && a.dispatchedAt instanceof Date && a.dispatchedAt.getTime() === w.dispatchAtMs;
      if (!ok) return { kind: 'unproved' };
      return { kind: 'payable', evidence: {
        legacyAttemptId: w.attemptId, originalRowDigest: input.originalRowDigest,
        classification: { capability: 'text.generate', route: F.routeId, model: F.model, provider: F.provider, purpose: 'writer-mission.v1', accountId: w.accountId, storyId: null },
        dispatchAtMs: w.dispatchAtMs,
        actual: { requests: '1', input_tokens: String(F.promptTokens), generated_tokens: String(F.completionTokens), microusd: String(F.chargedMicrousd), background_jobs: '0' },
        provenanceDigest: createHash('sha256').update(`seed-witness:${bind.runId}:${bind.databaseOid}:${bind.database}:${bind.sourceSha}:${w.attemptId}:${input.originalRowDigest}`).digest('hex'),
        issuer: F.issuer, externalGenerationId: w.externalId } };
    } catch { return { kind: 'unproved' }; }
  };
}
async function readSeedFacts({ adminDatabase, witness, verifier }) {
  const db = await import('@offscreen/db');
  const { resolveLegacyFactLocked } = legacyFacts();
  const { storytellerAttempt } = storytellerSchema();
  return adminDatabase.transaction(ADMIN_POLICY, async (tx) => {
    await db.acquireTransactionAdvisoryLock(tx, LEGACY_ADVISORY_LOCK_KEY);
    const all = await tx.select().from(storytellerAttempt).limit(2);
    if (all.length !== 1 || all[0].id !== witness.attemptId) throw fail('seed-witness-invalid');
    const r = await resolveLegacyFactLocked(tx, all[0], verifier);
    if (r.kind !== 'ok') throw fail('seed-witness-invalid');
    return r.value;
  });
}
async function captureSeedEvidence({ adminDatabase, witness, bind }) {
  const v = await readSeedFacts({ adminDatabase, witness, verifier: createSeedWitnessVerifier(witness, bind) });
  return Object.freeze({ evidence: v.evidence, originalRowDigest: v.originalRowDigest });
}
async function readSeedDigest({ adminDatabase, witness, bind }) {
  return (await readSeedFacts({ adminDatabase, witness, verifier: createSeedWitnessVerifier(witness, bind) })).originalRowDigest;
}
/**
 * The exact frozen verifier for an admitted owned object. The witness must exist, belong to the exact object and still match its
 * DB/OID/run/source binding; an empty or missing witness never yields a verifier.
 */
export function frozenLegacyVerifierFor(owned) {
  if (!isOwnedFixture(owned)) throw fail('not-owned-fixture');
  const w = WITNESS.get(owned);
  if (!w) throw fail('seed-witness-missing');
  if (w.runId !== owned.runId || w.sourceSha !== owned.sourceSha || w.database !== owned.database || w.databaseOid !== owned.databaseOid
    || w.evidence?.legacyAttemptId !== w.attemptId || w.evidence?.originalRowDigest !== w.originalRowDigest) throw fail('seed-witness-crossed');
  return legacyFacts().createLegacyFactVerifier([w.evidence]);
}

const GUARDED = new WeakSet();
const OWNER_CLIENT_RECEIPT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const CREATE_ID = /^[a-fA-F0-9]{12,64}$/;

/**
 * IF-E1-22 2.1: constructor compatible with the shared owner's `new Client(config)` (`connect/query/end`). Every raw connect/statement is
 * admitted by `admit()` (returns the positive remaining ms, throws static otherwise); the attempted raw handle is registered BEFORE connect;
 * only a literal ROLLBACK of this wrapper's open transaction and `end()` run under cleanup authority (`cleanupAdmit`); one pending
 * connect/query at a time; the actual end attempt is memoized and a refused end is never a successful close. `tracker` receives one record
 * per wrapper so the fixture can prove every opened raw client was positively ended before any container removal.
 */
export function createGuardedOwnerClient(Client, { admit, cleanupAdmit, register, tracker }) {
  return class GuardedOwnerClient {
    #cfg; #rec; #raw = null; #endP = null; #called = false;
    constructor(config) {
      this.#cfg = { ...config };
      this.#rec = { rawCreated: false, pending: false, connected: false, tx: 'none', endState: 'none', rollbackFailed: false };
      tracker.push(this.#rec);
      GUARDED.add(this);
    }
    async connect() {
      if (this.#called) throw fail('connect-repeated');
      this.#called = true;
      const left = admit();
      const bound = (orig, cap) => Math.max(1, Math.floor(Math.min(cap, typeof orig === 'number' && orig > 0 ? orig : cap, left)));
      const cfg = { ...this.#cfg, connectionTimeoutMillis: bound(this.#cfg.connectionTimeoutMillis, 5_000), statement_timeout: bound(this.#cfg.statement_timeout, 60_000) };
      try { this.#raw = new Client(cfg); } catch { throw fail('connect-failed'); }
      this.#rec.rawCreated = true;
      register((ctl) => this.#close(ctl));
      this.#rec.pending = true;
      try { await this.#raw.connect(); this.#rec.connected = true; } finally { this.#rec.pending = false; }
    }
    async query(text, params) {
      const rec = this.#rec;
      if (typeof text !== 'string' || (params !== undefined && !Array.isArray(params))) throw fail('query-refused');
      if (!rec.connected || rec.pending || this.#endP !== null) throw fail('query-refused');
      const lit = text.trim().toUpperCase();
      const rollback = lit === 'ROLLBACK' && params === undefined && (rec.tx === 'open' || rec.tx === 'unknown');
      if (rollback) cleanupAdmit(undefined); else admit();
      rec.pending = true;
      try {
        const r = params === undefined ? await this.#raw.query(text) : await this.#raw.query(text, params);
        if (lit === 'BEGIN') rec.tx = 'open'; else if (lit === 'COMMIT' || rollback) rec.tx = 'none';
        return r;
      } catch (e) {
        if (lit === 'COMMIT') rec.tx = 'unknown';
        if (rollback) rec.rollbackFailed = true;
        throw e;
      } finally { rec.pending = false; }
    }
    end() { return this.#close(undefined); }
    async #close(ctl) {
      const rec = this.#rec;
      if (!rec.rawCreated) return;
      if (this.#endP !== null) return this.#endP;
      if (rec.pending) throw fail('cleanup-ambiguous'); // never end a connect/query that is still unsettled
      cleanupAdmit(ctl); // refused-before-start: not cached, not a close
      rec.endState = 'pending';
      this.#endP = (async () => { try { await this.#raw.end(); rec.endState = 'ended'; } catch (e) { rec.endState = 'failed'; throw e; } })();
      return this.#endP;
    }
  };
}

/**
 * Acquire resource only after admission. deps:
 * {run, Client, Pool, custodyDir, sourceSha, runId?, migrationsDir, createDatabase, applyMigrations,
 *  seedHistorical(adminQuery, ctx), env?, signal?, deadlineMs?, now?, cleanupDeadlineMs?, owns?}
 * The whole control {signal,deadlineMs,now,cleanupDeadlineMs,owns} governs setup and every later effect; `attach(ctl)` replaces it;
 * `release(ctl)` uses the runner-granted fresh cleanup control. No control => isolated unit fixture (no deadline).
 */
export async function createFixtureDb(admission, deps) {
  if (admission?.ok !== true || admission.live !== true) throw fail('admission-required');
  for (const k of ['run', 'Client', 'Pool', 'custodyDir', 'sourceSha', 'migrationsDir', 'createDatabase', 'applyMigrations']) {
    if (deps?.[k] === undefined) throw fail('adapter-missing');
  }
  const mkControl = (c) => ({ signal: c?.signal ?? null, deadlineMs: c?.deadlineMs ?? null, now: c?.now ?? null, cleanupDeadlineMs: c?.cleanupDeadlineMs ?? null, owns: c?.owns ?? null });
  let control = mkControl(deps);
  const bounded = (c) => c !== null && (c.deadlineMs !== null || typeof c.owns === 'function');
  let journalLost = false;
  /** Ordinary effect admission: static refusal after a lost journal acknowledgment, abort, lost ownership or deadline. Returns positive remaining ms. */
  const admit = () => { if (journalLost) throw fail('journal-write-failed'); return remainingDeadlineMs(control); };
  const checkpoint = () => { admit(); };
  let cleanupBase = null;
  /** Cleanup authority: the runner-granted fresh control, else a fresh independent control capped by the phase grace; null only for isolated fixtures. */
  const cleanupAdmit = (ctl) => {
    const c = ctl ?? cleanupBase ?? (bounded(control) ? deriveCleanupControl(control, FIXTURE_CLEANUP_MS).control : null);
    if (c !== null) checkDeadline(c);
    return c;
  };
  const ownJournal = deps.journal ? null : openResourceJournal(deps.custodyDir, undefined, deps.fs);
  const journal = deps.journal ?? ownJournal;
  const registry = deps.registry ?? createDisposalRegistry({ journal });
  // `deps.resource` is a test seam for the four owner functions; the default is the real Docker owner.
  const owner = deps.resource ?? { ...(await dockerPlan()), ...(await docker()) };
  const { planPostgresDockerResource, createPostgresDockerResource, releasePostgresDockerResource, cleanupPartialPostgresDockerResource } = owner;
  const runId = deps.runId ?? randomBytes(8).toString('hex');
  let plan = null;
  const cap = { id: null, contradiction: false };
  let createCalls = 0;
  const keep = (rec) => { try { journal.append(rec); } catch { journalLost = true; } };
  // Immediate acknowledgment (2.2): the single normal `resource-acquired`; the captured ID is retained locally before any journal call.
  const publishAck = (id, extra = {}) => { try { journal.append({ event: 'resource-acquired', ownerReceiptId: id, ...extra }); } catch { journalLost = true; } };
  const phase = createPhaseCommand(deps.run, () => control);
  const ownerRun = (command, args = [], opts) => {
    if (journalLost) return skippedCommandResult();
    const isCreate = plan !== null && command === 'docker' && args[0] === 'create' && args[1] === '--name' && args[2] === plan.containerName;
    if (isCreate && (createCalls += 1) > 1) { cap.contradiction = true; return skippedCommandResult(); }
    const r = phase(command, args, opts);
    if (isCreate) {
      const clean = r !== null && typeof r === 'object' && r.ok === true && r.status === 0 && !r.timedOut && !r.missing && !r.error && typeof r.stdout === 'string' && CREATE_ID.test(r.stdout.trim());
      if (clean) { cap.id = r.stdout.trim(); publishAck(cap.id, { partial: true }); } // before returning to the owner
      else if (r?.ok === true) cap.contradiction = true;
    }
    return r;
  };
  const tracker = [];
  const trackerClean = () => tracker.every((r) => !r.rawCreated || (r.endState === 'ended' && !r.pending));
  const GuardedClient = createGuardedOwnerClient(deps.Client, { admit, cleanupAdmit, register: (fn) => registry.register('client', 'owner-pg', fn), tracker });
  const plainTrack = (kind, label, obj, method) => (GUARDED.has(obj) ? obj : trackDisposable(registry, kind, label, obj, method));
  /** Owner disposal of the exact acknowledged ID only: registry (all attempted raw handles) first, then the owner; withheld when anything is incomplete. */
  const cleanupOwned = async ({ resource, partial }) => {
    let cc;
    try { cc = cleanupAdmit(); } catch { return { ok: false, withheld: true }; }
    try { await registry.disposeAll(cc); } catch { /* reported through registry */ }
    if (registry.incomplete || !trackerClean()) return { ok: false, withheld: true };
    const run = createStrictCleanupCommand(createPhaseCommand(deps.run, () => cc));
    try {
      return partial
        ? await cleanupPartialPostgresDockerResource({ containerId: cap.id, plan, run, partialResource: resource })
        : await releasePostgresDockerResource({ resource, plan, run });
    } catch { return { ok: false }; }
  };
  const disposition = (c, via, extra = {}) => keep({ event: c.ok ? 'resource-released' : 'resource-unresolved', containerId: cap.id, via, ...extra });

  const base = { profile: 'single', runId, env: deps.env ?? {}, run: ownerRun };
  let created = null; let ownerThrew = false; let intentWritten = false; let thrownCode = null;
  try {
    checkpoint();
    const planned = planPostgresDockerResource({ ...base, live: false });
    if (!planned.ok) { ownJournal?.close(); throw fail('plan-refused'); }
    plan = planned.plan;
    checkpoint();
    // Intent is journaled BEFORE acquisition. Without a later resource-acquired it stays unresolved-intent and is never destroyed by name.
    journal.append({ event: 'resource-intent', kind: 'postgres-docker', runId, containerName: plan.containerName });
    intentWritten = true;
    const left = admit();
    created = await createPostgresDockerResource({
      ...base, live: true, plan, Client: GuardedClient,
      ...(typeof control.now === 'function' ? { now: control.now } : {}), ...(typeof deps.sleep === 'function' ? { sleep: deps.sleep } : {}),
      startupTimeoutMs: Math.max(1, Math.floor(Math.min(90_000, left))),
    });
  } catch (e) {
    if (plan === null || !intentWritten) { ownJournal?.close(); throw e; } // nothing acquired yet: no intent => no custody
    ownerThrew = true; thrownCode = typeof e?.code === 'string' ? e.code : null;
  }
  // Reconcile every supplied identifier against the one acknowledgment (no second lifecycle transition).
  const returned = [created?.containerId, created?.ownerReceipt?.containerId, created?.resource?.containerId].filter((x) => x !== undefined && x !== null);
  let conflict = cap.contradiction || returned.some((x) => typeof x !== 'string' || !OWNER_CLIENT_RECEIPT.test(x));
  if (!conflict && cap.id !== null && returned.some((x) => x !== cap.id)) conflict = true;
  if (!conflict && cap.id === null && returned.length > 0) {
    if (deps.resource === undefined || new Set(returned).size !== 1) conflict = true; // the real owner cannot omit the preceding command acknowledgment
    else { cap.id = returned[0]; publishAck(cap.id, created.ok ? { receipt: created.ownerReceipt } : { partial: true }); }
  }
  if (created?.ok === true && cap.id === null) conflict = true;
  if (ownerThrew || created === null || created.ok !== true || conflict) {
    if (created !== null && created.ok !== true) keep({ event: 'create-failed', reason: created.reason, receipt: created.ownerReceipt ?? null });
    else keep({ event: 'create-failed', reason: ownerThrew ? 'owner-failed' : 'receipt-conflict' });
    if (cap.id !== null && conflict) keep({ event: 'resource-unresolved', containerId: cap.id, via: 'receipt-conflict' });
    else if (cap.id !== null) { const c = await cleanupOwned({ resource: undefined, partial: true }); disposition(c, 'partial-cleanup'); }
    else keep({ event: 'create-unacknowledged' });
    ownJournal?.close();
    throw fail(journalLost ? 'journal-write-failed' : conflict ? 'cleanup-ambiguous' : (thrownCode === 'group-timeout' || thrownCode === 'aborted' || thrownCode === 'clock-invalid' ? thrownCode : 'resource-create-failed'));
  }
  const ownerReceiptId = cap.id;
  const res = created.resource;
  if (journalLost) {
    // Acknowledged but not journaled: the local ID is retained; owner cleanup only while authority is valid and all handles settled.
    const rel = await cleanupOwned({ resource: res, partial: false });
    disposition(rel, 'owner-receipt', { reason: 'acknowledgment-journal-failed' });
    ownJournal?.close();
    throw fail('journal-write-failed');
  }
  let releaseP = null;
  const release = (ctl) => {
    if (releaseP !== null) return releaseP;
    cleanupBase = ctl ?? null;
    try { cleanupAdmit(); } catch { return Promise.resolve(false); } // no authority: nothing destructive, not memoized
    releaseP = (async () => {
      const r = await cleanupOwned({ resource: res, partial: false });
      disposition(r, 'owner-receipt', { reason: r.reason ?? (r.withheld ? 'disposal-incomplete' : null) });
      ownJournal?.close();
      return r.ok === true && !registry.failed;
    })();
    return releaseP;
  };
  try {
    checkpoint();
    const rp = randomBytes(18).toString('hex');
    const op = randomBytes(18).toString('hex');
    const admin = await res.adminObserver.connectClient();
    let dbOid;
    try {
      const idr = await admin.query('SELECT oid::int AS oid FROM pg_database WHERE datname=current_database()');
      dbOid = idr.rows[0].oid;
    } finally { await admin.end().catch(() => {}); }
    checkpoint();
    const conn = (user, password) => ({ host: res.host, port: res.port, database: res.database, user, password });
    const migOwner = conn(res.runtimeRole, plan.credentials.runtimePassword);
    const clampMs = (n) => Math.max(1, Math.floor(Math.min(n, admit())));
    const prefix = copyHistoricalPrefix(deps.migrationsDir);
    await deps.applyMigrations(toDatabaseConfig(migOwner, { statement_timeout: clampMs(60_000), connectionTimeoutMillis: clampMs(5_000) }), prefix.dir);
    journal.append({ event: 'prefix-applied', tags: prefix.prefixTags.length });
    checkpoint();
    const adminClient = plainTrack('client', 'admin-observer', await res.adminObserver.connectClient(), 'end');
    const q = async (text, params) => { checkpoint(); return (await adminClient.query(text, params)).rows; };
    const seeded = await (deps.seedHistorical ?? seedHistoricalFixture)(q, { runId });
    const before = await snapshotLegacy(q);
    checkpoint();
    const conn0 = (user, password) => ({ host: res.host, port: res.port, database: res.database, user, password });
    const adminDatabase = trackDisposable(registry, 'managed-database', 'admin', deps.createDatabase(toDatabaseConfig(conn0(res.adminRole, plan.credentials.adminPassword)), () => {}), 'close');
    // Positive evidence exists only for a real seed witness read back from the actual original rows (before the migration append).
    // A fake setup seam without a witness yields none, and effects then refuse.
    const seedEvidence = isSeedWitness(seeded)
      ? await captureSeedEvidence({ adminDatabase, witness: seeded, bind: { runId, databaseOid: dbOid, database: res.database, sourceSha: deps.sourceSha } })
      : null;
    checkpoint();
    await deps.applyMigrations(toDatabaseConfig(migOwner, { statement_timeout: clampMs(60_000), connectionTimeoutMillis: clampMs(5_000) }), deps.migrationsDir);
    journal.append({ event: 'full-applied' });
    checkpoint();
    // verify prefix identities preserved after append
    const after = await snapshotLegacy(q);
    compareHistoricalSnapshots(before, after);
    if (seedEvidence !== null) {
      checkpoint();
      const again = await readSeedDigest({ adminDatabase, witness: seeded, bind: { runId, databaseOid: dbOid, database: res.database, sourceSha: deps.sourceSha } });
      if (again !== seedEvidence.originalRowDigest) throw fail('historical-rows-changed');
    }
    for (const stmt of buildRoleGrantStatements({ database: res.database, runtimePassword: rp, operatorPassword: op })) { checkpoint(); await adminClient.query(stmt); }
    journal.append({ event: 'roles-created' });
    checkpoint();
    const owned = Object.freeze({
      kind: 'owned-fixture-db', runId, sourceSha: deps.sourceSha, containerId: res.containerId,
      database: res.database, databaseOid: dbOid, host: res.host, port: res.port,
      migrationAdminRole: res.runtimeRole, adminRole: res.adminRole,
    });
    OWNED.add(owned);
    if (seedEvidence !== null) WITNESS.set(owned, Object.freeze({ runId, databaseOid: dbOid, database: res.database, sourceSha: deps.sourceSha, attemptId: seeded.attemptId, evidence: seedEvidence.evidence, originalRowDigest: seedEvidence.originalRowDigest }));
    const adminConn = conn(res.adminRole, plan.credentials.adminPassword);
    const roleConn = {
      runtime: conn(RUNTIME_ROLE, rp),
      operator: conn(OPERATOR_ROLE, op),
    };
    return Object.freeze({
      owned, seeded, historicalPrefix: before, historicalBefore: after, prefix: { tags: prefix.prefixTags, next: prefix.nextTag },
      q, adminClient,
      adminDatabase,
      database: (role, opts = {}) => { checkpoint(); return trackDisposable(registry, 'managed-database', role, deps.createDatabase(toDatabaseConfig(roleConn[role], opts), () => {}), 'close'); },
      roleConn: (role) => Object.freeze({ ...roleConn[role] }),
      pool: (role) => { checkpoint(); return trackDisposable(registry, 'pool', role, new deps.Pool({ ...roleConn[role], max: 1 }), 'end'); },
      journal, registry, ownerReceiptId,
      checkpoint,
      attach: (ctl = {}) => { control = mkControl(ctl); },
      release: (ctl) => release(ctl),
    });
  } catch (error) {
    // Acknowledged cleanup is attempted independently of journal health (every journal write here is nonthrowing) but only under a valid
    // fresh cleanup control with every attempted raw handle positively ended; otherwise the exact ID stays unresolved (never deleted).
    keep({ event: 'setup-failed', code: error?.code ?? 'setup-failed' });
    const c = await cleanupOwned({ resource: res, partial: true });
    disposition(c, 'partial-cleanup');
    ownJournal?.close();
    throw fail(journalLost ? 'journal-write-failed' : (error?.code ?? 'fixture-setup-failed'));
  }
}

async function readSnapshotRows(q, text) {
  let rows;
  try { rows = await q(text); } catch { throw fail('snapshot-read-failed'); }
  if (!Array.isArray(rows)) throw fail('snapshot-read-failed');
  return rows;
}
async function snapshotLegacy(q) {
  const out = {};
  for (const t of LEGACY_SNAPSHOT_TABLES) out[t] = await readSnapshotRows(q, `SELECT to_jsonb(x) AS r FROM ${t} x ORDER BY 1`);
  out.ledger = await readSnapshotRows(q, 'SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id');
  return out;
}
/** Five legacy tables byte-exact; migration ledger: old prefix unchanged and a real appended tail (never whole-ledger equality). */
export function compareHistoricalSnapshots(before, after) {
  for (const t of LEGACY_SNAPSHOT_TABLES) {
    if (!Array.isArray(before?.[t]) || !Array.isArray(after?.[t])) throw fail('snapshot-read-failed');
    if (canon(before[t]) !== canon(after[t])) throw fail('historical-rows-changed');
  }
  const b = before?.ledger; const a = after?.ledger;
  if (!Array.isArray(b) || !Array.isArray(a)) throw fail('snapshot-read-failed');
  if (a.length < b.length || canon(a.slice(0, b.length)) !== canon(b)) throw fail('migration-ledger-prefix-changed');
  if (a.length === b.length) throw fail('migration-ledger-not-appended');
  return { appended: a.length - b.length };
}
export const snapshotLegacyRows = snapshotLegacy;

function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
}
export const canonicalPlanBytes = (plan) => canon(plan);

/** Atomic fixture-only historical import (5.1). */
export async function activateHistoricalFixture({ owned, adminDatabase, verifyLegacyFact, expectedPlan, failAfterClaims = false, deps = {} }) {
  if (!isOwnedFixture(owned)) throw fail('not-owned-fixture');
  if (typeof adminDatabase?.transaction !== 'function' || typeof verifyLegacyFact !== 'function' || !expectedPlan) throw fail('adapter-missing');
  const { sql } = await import('drizzle-orm');
  const db = await import('@offscreen/db');
  const { planLegacyCutover } = legacyCutover();
  const rows = (r) => (Array.isArray(r?.rows) ? r.rows : []);
  let receiptOut;
  try {
    receiptOut = await adminDatabase.transaction(ADMIN_POLICY, async (tx) => {
      await db.acquireTransactionAdvisoryLock(tx, LEGACY_ADVISORY_LOCK_KEY);
      const id = rows(await tx.execute(sql`SELECT current_database() AS db, (SELECT oid::int FROM pg_database WHERE datname=current_database()) AS oid, current_user AS usr`))[0];
      if (id?.db !== owned.database || id?.oid !== owned.databaseOid || id?.usr !== owned.adminRole) throw fail('target-mismatch');
      const lane = rows(await tx.execute(sql`SELECT mode, stopped, activation_receipt, revision FROM inference_paid_lane WHERE id='primary'`));
      if (lane.length !== 1 || lane[0].mode !== 'disabled' || lane[0].stopped !== true || lane[0].activation_receipt !== null) throw fail('lane-not-pristine');
      const before = await snapshotTx(tx, sql, rows);
      const plan = await planLegacyCutover(tx, verifyLegacyFact);
      if (plan.kind !== 'ok') throw fail('plan-refused');
      const p = plan.value;
      if (canon(p) !== canon(expectedPlan) || p.planHash !== expectedPlan.planHash || p.laneRevision !== expectedPlan.laneRevision || p.historyDigest !== expectedPlan.historyDigest) throw fail('stale-plan');
      const existing = Number(rows(await tx.execute(sql`SELECT count(*)::int AS n FROM inference_generation_claim`))[0].n);
      for (const c of p.claimAdditions) {
        const ins = rows(await tx.execute(sql`INSERT INTO inference_generation_claim (issuer_namespace, external_generation_id, legacy_attempt_id, attempt_id, observed_at, provenance, correlation_hash)
          VALUES (${c.issuerNamespace}, ${Buffer.from(c.externalGenerationId, 'utf8')}, ${c.legacyAttemptId}, NULL, clock_timestamp(), ${JSON.stringify(c.provenance)}::jsonb, ${c.correlationHash}) RETURNING legacy_attempt_id`));
        if (ins.length !== 1) throw fail('claim-insert-count');
      }
      const after = Number(rows(await tx.execute(sql`SELECT count(*)::int AS n FROM inference_generation_claim`))[0].n);
      if (after !== existing + p.claimAdditions.length) throw fail('claim-axis-mismatch');
      const replan = await planLegacyCutover(tx, verifyLegacyFact);
      if (replan.kind !== 'ok' || replan.value.claimAdditions.length !== 0) throw fail('claim-axis-mismatch');
      if (failAfterClaims) throw fail('injected-after-claims');
      const receipt = { schemaVersion: 1, fixture: true, runId: owned.runId, sourceSha: owned.sourceSha, verifiedEvidenceDigest: p.planHash };
      const cas = rows(await tx.execute(sql`UPDATE inference_paid_lane SET mode='new-exclusive', stopped=false, revision=revision+1, updated_at=clock_timestamp(), activation_receipt=${JSON.stringify(receipt)}::jsonb
        WHERE id='primary' AND mode='disabled' AND stopped AND activation_receipt IS NULL AND revision=${p.laneRevision} RETURNING revision`));
      if (cas.length !== 1) throw fail('lane-cas-failed');
      return { before, claims: p.claimAdditions.length, receipt };
    });
  } catch (error) {
    if (error?.category === 'commit-unknown') {
      const rd = await inspectOwned(adminDatabase, sql, rows, owned);
      throw fail(rd ? 'ambiguous-commit-inspected' : 'ambiguous-commit');
    }
    throw error instanceof Error && error.code ? error : fail('activation-failed');
  }
  if (!receiptOut) throw fail('activation-failed');
  const post = await adminDatabase.transaction({ ...ADMIN_POLICY, readOnly: true }, async (tx) => ({
    snap: await snapshotTx(tx, sql, rows),
    lane: rows(await tx.execute(sql`SELECT mode, stopped, revision, activation_receipt FROM inference_paid_lane WHERE id='primary'`))[0],
    claims: Number(rows(await tx.execute(sql`SELECT count(*)::int AS n FROM inference_generation_claim WHERE legacy_attempt_id IS NOT NULL AND attempt_id IS NULL`))[0].n),
  }));
  if (canon(post.snap) !== canon(receiptOut.before)) throw fail('history-changed');
  if (post.lane.mode !== 'new-exclusive' || post.lane.stopped !== false || post.claims < receiptOut.claims) throw fail('postcondition-failed');
  return Object.freeze({ claimsImported: receiptOut.claims, receipt: receiptOut.receipt, laneRevision: post.lane.revision });
}

async function snapshotTx(tx, sql, rows) {
  const out = {};
  for (const t of ['generation', 'storyteller_funding', 'storyteller_run', 'storyteller_operation', 'storyteller_attempt']) {
    out[t] = rows(await tx.execute(sql.raw(`SELECT to_jsonb(x) AS r FROM ${t} x ORDER BY 1::text`))).map((r) => r.r);
  }
  return out;
}
async function inspectOwned(adminDatabase, sql, rows, owned) {
  try {
    return await adminDatabase.transaction({ ...ADMIN_POLICY, readOnly: true }, async (tx) => {
      const r = rows(await tx.execute(sql`SELECT activation_receipt AS a FROM inference_paid_lane WHERE id='primary'`))[0];
      return r?.a?.runId === owned.runId;
    });
  } catch { return false; }
}

/** Lost COMMIT-ACK seam (5.2). Real COMMIT first; afterCommit throws once. */
export function createFaultDatabase({ pool, afterCommit, registry = null }) {
  const { createManagedClientRuntime } = managedClient();
  const { executeManagedTransaction } = executeMod();
  let fired = false;
  const runtime = createManagedClientRuntime({
    maxActive: 1, maxQueued: 0, acquireTimeoutMs: 1000,
    connect: async () => {
      const target = await pool.connect();
      return new Proxy(target, {
        get(_t, prop) {
          const value = Reflect.get(target, prop, target);
          if (prop === 'query') {
            return (...args) => {
              const query = target.query;
              if (args.length === 1 && args[0] === 'COMMIT') {
                return (async () => {
                  const result = await Reflect.apply(query, target, args);
                  if (!fired) { try { await afterCommit(); } catch (e) { fired = true; throw e; } }
                  return result;
                })();
              }
              return Reflect.apply(query, target, args);
            };
          }
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
    end: async () => { await pool.end(); },
  });
  let closing = null;
  const close = () => (closing ??= runtime.close());
  registry?.register('recording-proxy', 'fault-database', close);
  return Object.freeze({
    transaction: (policy, run) =>
      executeManagedTransaction({ withTransactionClient: runtime.withTransactionClient.bind(runtime), onBackgroundError: () => {} }, policy, run),
    close,
    get fired() { return fired; },
  });
}

// ---- observed contention (IF-E1-17 T03): recording client proxy + gate ----
// The custody lock is issued by acquireTransactionAdvisoryLock as drizzle `sql\`SELECT pg_advisory_xact_lock(${key}::bigint)\``,
// i.e. text `SELECT pg_advisory_xact_lock($1::bigint)` with the key as a bound parameter (packages/foundation/db concurrency.ts). The
// recognition rule therefore accepts both an inline literal and a bound first parameter, on a string or a {text, values} config.
export function lockStatement(args) {
  const first = args[0];
  const text = typeof first === 'string' ? first : first?.text;
  if (typeof text !== 'string' || !/pg_advisory_xact_lock\s*\(/i.test(text)) return null;
  const values = Array.isArray(first?.values) ? first.values : Array.isArray(args[1]) ? args[1] : [];
  const inline = /pg_advisory_xact_lock\s*\(\s*(\d+)/i.exec(text)?.[1];
  const key = inline ?? (values.length > 0 ? String(values[0]) : null);
  return { text, key };
}
export function createContentionLog() {
  const events = []; let seq = 0;
  return Object.freeze({ push: (e) => { const r = { seq: ++seq, ...e }; events.push(r); return r; }, list: () => events.slice() });
}
/** Per-actor gate: arm(n) pauses the actor after its n-th custody-lock grant (counted from arm time) until open(). */
export function createActorControl() {
  let locks = 0; let armedAt = null; let release = null; let gate = null; let paused = false;
  return {
    arm(nth = 1) { armedAt = locks + nth; gate = new Promise((r) => { release = r; }); return armedAt; },
    open() { release?.(); },
    noteLock() { locks += 1; return locks; },
    shouldPause(n) { return armedAt !== null && n === armedAt; },
    async hold() { paused = true; try { await gate; } finally { paused = false; armedAt = null; } },
    get paused() { return paused; },
    get locks() { return locks; },
  };
}
/** Recording proxy over a pg client: logs {actor,pid,event}; after the REAL custody-lock query returns, pauses on the gate. */
export function recordingClient(target, { actor, log, control, key = LEGACY_ADVISORY_LOCK_KEY }) {
  const pid = target.processID ?? null;
  log.push({ actor, pid, event: 'connected' });
  return new Proxy(target, {
    get(_t, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop !== 'query') return typeof value === 'function' ? value.bind(target) : value;
      return (...args) => (async () => {
        const lock = lockStatement(args);
        if (lock === null || lock.key !== String(key)) {
          const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
          log.push({ actor, pid, event: 'query', gated: control.paused, ctl: text === 'COMMIT' || text === 'ROLLBACK' ? text : undefined });
          return Reflect.apply(target.query, target, args);
        }
        log.push({ actor, pid, event: 'lock-issued' });
        const result = await Reflect.apply(target.query, target, args);
        const n = control.noteLock();
        log.push({ actor, pid, event: 'lock-granted', n });
        if (control.shouldPause(n)) { log.push({ actor, pid, event: 'gate-paused', n }); await control.hold(); log.push({ actor, pid, event: 'gate-opened', n }); }
        return result;
      })();
    },
  });
}
export function createRecordingDatabase({ pool, actor, log, registry = null }) {
  const { createManagedClientRuntime } = managedClient();
  const { executeManagedTransaction } = executeMod();
  const control = createActorControl();
  let closed = false;
  const runtime = createManagedClientRuntime({
    maxActive: 1, maxQueued: 0, acquireTimeoutMs: 1000,
    connect: async () => recordingClient(await pool.connect(), { actor, log, control }),
    end: async () => { await pool.end(); },
  });
  const closeOnce = async () => { if (closed) return; closed = true; await runtime.close(); };
  registry?.register('recording-proxy', `recording-${actor}`, closeOnce);
  return Object.freeze({
    actor, control,
    transaction: (policy, run) => executeManagedTransaction({ withTransactionClient: runtime.withTransactionClient.bind(runtime), onBackgroundError: () => {} }, policy, run),
    close: closeOnce,
    pid: () => log.list().filter((e) => e.actor === actor && e.pid !== null).map((e) => e.pid).at(-1) ?? null,
  });
}
const settledOutcome = (r) => (r.status === 'fulfilled' ? { status: 'fulfilled', value: r.value } : { status: 'rejected', code: r.reason?.code ?? null, custody: r.reason?.custody ?? null });
/**
 * Observed contention. Order is established only from observed state: winner paused holding the lock, loser's pid shown
 * ungranted in pg_locks, grant events and committed revisions. No COMMIT-ack ordering, no FIFO, no loser timestamp.
 * probes: {holderGranted(pid)->bool, waiterWaiting(pid)->bool}.
 */
export async function runObservedContention({ order, winner, loser, winnerNth, startWinner, startLoser, probes, log, timeoutMs = 5000, sleep = sleepMs }) {
  const until = async (pred, code) => {
    const t0 = Date.now();
    for (;;) { if (await pred()) return; if (Date.now() - t0 > timeoutMs) throw fail(code); await sleep(20); }
  };
  const armSeq = log.list().at(-1)?.seq ?? 0;
  winner.control.arm(winnerNth);
  const wp = Promise.resolve().then(startWinner).then((v) => ({ status: 'fulfilled', value: v }), (e) => ({ status: 'rejected', reason: e }));
  let lp = null;
  const abort = async (code) => { winner.control.open(); await wp; if (lp) await lp; throw fail(code); };
  const paused = () => log.list().find((e) => e.actor === winner.actor && e.event === 'gate-paused');
  try { await until(() => paused() !== undefined, 'contention-setup-failed'); } catch (e) { return abort(e.code); }
  const pausedEvent = paused();
  const winnerPid = pausedEvent.pid;
  if (!(await probes.holderGranted(winnerPid))) return abort('contention-holder-not-observed');
  lp = Promise.resolve().then(startLoser).then((v) => ({ status: 'fulfilled', value: v }), (e) => ({ status: 'rejected', reason: e }));
  try { await until(async () => { const p = loser.pid(); return p !== null && p !== winnerPid && (await probes.waiterWaiting(p)); }, 'contention-setup-failed'); } catch (e) { return abort(e.code); }
  const loserPid = loser.pid();
  const issuedWhileHeld = log.list().filter((e) => e.actor === winner.actor && e.seq > pausedEvent.seq && e.event === 'query');
  if (issuedWhileHeld.length > 0) return abort('winner-issued-beyond-gate');
  winner.control.open();
  const [w, l] = await Promise.all([wp, lp]);
  const grantEvents = log.list().filter((e) => e.event === 'lock-granted' && e.seq > armSeq).map(({ seq, actor, pid, n }) => ({ seq, actor, pid, n }));
  return { order, gateSeq: pausedEvent.seq, winnerPid, loserPid, waiterObserved: true, grantEvents, winner: settledOutcome(w), loser: settledOutcome(l) };
}

// ---- DatabaseConfig (packages/foundation/db/src/config.ts shape: connectionString-based) ----
export function toDatabaseConfig(conn, extra = {}) {
  const cs = `postgresql://${encodeURIComponent(conn.user)}:${encodeURIComponent(conn.password)}@${conn.host}:${conn.port}/${encodeURIComponent(conn.database)}`;
  return {
    connectionString: cs, max: 2, connectionTimeoutMillis: 1000, statement_timeout: 5000,
    idle_in_transaction_session_timeout: 5000, idleTimeoutMillis: 5000,
    managed: { queueLimit: 1, acquireTimeoutMs: 1000 }, ...extra,
  };
}

// ---- historical seed (columns from wr03-writer-mission-custody.integration.test.mjs and 0000/0017 DDL) ----
export const HISTORICAL_FACT = Object.freeze({
  chargedMicrousd: 400, promptTokens: 2000, completionTokens: 166, totalTokens: 2166,
  issuer: 'openrouter:production', routeId: 'fake:economy', model: 'fixture-model-v1', provider: 'fixture-provider',
});
export async function seedHistoricalFixture(q) {
  const userId = randomUUID(); const generationId = randomUUID(); const accountId = randomUUID();
  const runId = randomUUID(); const attemptId = randomUUID();
  const externalId = `gen-hist-${attemptId.slice(0, 8)}`;
  const F = HISTORICAL_FACT;
  await q(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1,'IF-E1',$2,true,now(),now())`, [userId, `${userId}@example.test`]);
  await q(`INSERT INTO generation (id, owner_id, kind, status_revision, input, state) VALUES ($1,$2,'writer-mission.v1',0,'{}'::jsonb,'pending')`, [generationId, userId]);
  await q(`INSERT INTO storyteller_funding (id, limit_microusd, stopped, verified_at) VALUES ($1,250000,false,now())`, [accountId]);
  await q(`INSERT INTO storyteller_run (id, account_id, limit_microusd, max_attempts, enabled) VALUES ($1,$2,250000,6,true)`, [runId, accountId]);
  await q(`INSERT INTO storyteller_operation (generation_id, account_id, run_id, owner_id, purpose, resources, state, max_model_rounds, dispatched_rounds, max_input_tokens, consumed_input_tokens, max_generated_tokens, consumed_generated_tokens, max_reasoning_tokens, max_microusd, consumed_microusd)
    VALUES ($1,$2,$3,$4,'writer-mission','{}'::jsonb,'complete',6,1,12288,2000,4096,166,0,250000,400)`, [generationId, accountId, runId, userId]);
  const inserted = await q(`INSERT INTO storyteller_attempt (id, generation_id, account_id, run_id, owner_id, story_id, purpose, storyteller_profile_id, storyteller_profile_revision, task_input_version,
      prompt_version, recipe_version, resource_policy_version, requested_model, requested_provider, price_version, attribution, state, reserved_microusd, reserved_input_tokens,
      reserved_generated_tokens, reserved_reasoning_tokens, estimated_microusd, estimated_input_tokens, estimation_method, charged_microusd, calculated_microusd, reconciliation,
      request_bytes, prompt_tokens, completion_tokens, total_tokens, policy, provider_id, reported_model, dispatched_at, settled_at)
    VALUES ($1,$2,$3,$4,$5,NULL,'writer-mission.v1','writer-mission.v1',1,1,'writer-mission.v1','writer-mission.v1','writer-mission.v1',$6,$7,'fixture.v1','{"kind":"writer-mission.v1"}'::jsonb,
      'settled',0,0,0,0,400,2000,'fixture',400,400,'matched',128,2000,166,2166,$8::jsonb,$9,$6,now()-interval '2 days',now()-interval '2 days') RETURNING dispatched_at`,
    [attemptId, generationId, accountId, runId, userId, F.model, F.provider, JSON.stringify({ routeId: F.routeId, version: 'fixture-legacy.v1' }), externalId]);
  // The generation is terminal: succeeded, linked to its attempt (state shape requires attempt_id and output together).
  await q(`UPDATE generation SET state='succeeded', attempt_id=$2, output='{"fixture":"historical"}'::jsonb WHERE id=$1`, [generationId, attemptId]);
  const dispatchAtMs = new Date(inserted[0].dispatched_at).getTime();
  if (!Number.isSafeInteger(dispatchAtMs)) throw fail('seed-dispatch-instant-invalid');
  await q('UPDATE storyteller_funding SET settled_microusd = 400 WHERE id=$1', [accountId]);
  await q('UPDATE storyteller_run SET settled_microusd = 400, admitted_attempts = 1 WHERE id=$1', [runId]);
  return { userId, generationId, accountId, runId, attemptId, externalId, dispatchAtMs };
}

// ---- SQL harness: real public custody factories over managed databases ----
const usageCustodyAuthority = lazy('../../../../../packages/commerce/usage-custody/dist/src/authority/authority.js');
const usageCustodyRuntime = lazy('../../../../../packages/commerce/usage-custody/dist/src/runtime-factory.js');
const usageCustodyOperator = lazy('../../../../../packages/commerce/usage-custody/dist/src/operator.js');
const usageCustodyEncoding = lazy('../../../../../packages/commerce/usage-custody/dist/src/encoding.js');
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const NS_ID = '11111111-2222-4333-8444-555555555555';
const E1_ATTEMPT_ENVELOPE = Object.freeze({ requests: '1', input_tokens: '128000', generated_tokens: '1024', microusd: '19815', background_jobs: '0' });
const E1_TWO_ROUND_ENVELOPE = Object.freeze({ requests: '2', input_tokens: '256000', generated_tokens: '2048', microusd: '39630', background_jobs: '0' });
const SYNTHETIC_ISSUER = 'fixture-issuer-b';
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const inferenceDist = (rel) => import(new URL(`../../../../../packages/ai/inference/dist/${rel}`, import.meta.url).href);
const LIMITS = {
  maxInputTokensPerRequest: 128_000, maxSerializedBytesPerRequest: 50_000, maxGeneratedTokensPerRequest: 1_024,
  maxReasoningTokensPerRequest: 2_000, maxInputTokensPerOperation: 256_000, maxGeneratedTokensPerOperation: 2_048,
  maxModelRoundsPerOperation: 5, maxReadsPerOperation: 10, maxRetainedReadBytes: 100_000,
  maxMicrousdPerOperation: '100000', maxInFlightDispatches: 20, maxBackgroundJobsPerWindow: 100,
};
const profileBase = (id, routes) => ({ schemaVersion: 1, id, revision: 1, enabled: true, allowedRoutes: routes, defaultRoute: routes[0], fundingModes: ['prepaid'], recovery: 'auto-resume', limits: LIMITS });
const rolling = { kind: 'rolling', durationSeconds: 86_400 };
const def = (id, scope, metric, limit, version = 1, window = rolling) => ({ id, version, scope, metric, limit: String(limit), window });

/** Real E1 custody RouteAuthority derived from the compiled inference route and custody digest functions. */
export async function buildE1RouteAuthority(dbNowMs) {
  const A = usageCustodyAuthority();
  const { inferenceRoute, inferenceRouteHash } = await inferenceDist('route.js');
  const base = {
    routeId: inferenceRoute.routeId, routeRevision: 1, priceVersion: inferenceRoute.priceVersion, routeHash: inferenceRouteHash,
    executionPolicyDigest: '', sourceDigest: A.E1_SOURCE_DIGEST, model: inferenceRoute.model, provider: inferenceRoute.baseProvider,
    issuer: inferenceRoute.issuer, perAttempt: { ...E1_ATTEMPT_ENVELOPE },
    recipeEnvelopes: { 'direct.v1': { ...E1_ATTEMPT_ENVELOPE }, 'read-then-result.v1': { ...E1_TWO_ROUND_ENVELOPE } },
    maxWireBytes: inferenceRoute.maxWireUtf8Bytes, validUntilMs: Number(dbNowMs) + 86_400_000,
  };
  return Object.freeze({ ...base, executionPolicyDigest: A.computeExecutionPolicyDigest(base) });
}

/** SYNTHETIC custody identity for the single distinct-issuer uniqueness case; never used by ordinary operations. */
export function deriveSyntheticIssuerRoute(real) {
  const A = usageCustodyAuthority();
  const base = { ...real, routeId: `${real.routeId}:synthetic-issuer-b`, issuer: SYNTHETIC_ISSUER, executionPolicyDigest: '' };
  return Object.freeze({ ...base, executionPolicyDigest: A.computeExecutionPolicyDigest(base) });
}

const costLexemeFor = (microusd) => {
  const digits = String(microusd).padStart(7, '0');
  const lexeme = `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/0+$/, '');
  return lexeme.endsWith('.') ? `${lexeme}0` : lexeme;
};

/** Synthetic OpenRouter completion JSON text consumed by the real compiled normalizer (offline; no network). */
export function synthesizeCompletionBody({ phase, id = `gen-${randomUUID()}`, input = 78000, output = 500, charge = 12000, invalidContent = false, omitCost = false, omitId = false, omitUsage = false, canary = null }) {
  const choice = phase === 'tool'
    ? { finish_reason: invalidContent ? 'stop' : 'tool_calls', message: { role: 'assistant', content: invalidContent && canary ? canary : null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read_source', arguments: '{"id":"src-1"}' } }] } }
    : { finish_reason: invalidContent ? 'length' : 'stop', message: { role: 'assistant', content: invalidContent && canary ? canary : '{"answer":"ok"}' } };
  const body = { model: 'openai/gpt-4o-mini', provider: 'OpenAI', choices: [choice] };
  if (!omitId) body.id = id;
  if (!omitUsage) {
    body.usage = { prompt_tokens: input, completion_tokens: output, total_tokens: input + output };
    if (!omitCost) body.usage.cost = '__COST__';
  }
  return JSON.stringify(body).replace('"__COST__"', costLexemeFor(charge));
}

/** Synthetic OpenRouter generation-lookup JSON text (bounded; consumed by the real normalizeGenerationLookup; no network). */
export function synthesizeLookupBody({ id, input = 78000, output = 500, charge = 12000, model = 'openai/gpt-4o-mini', provider = 'OpenAI' }) {
  const body = { data: { id, model, provider, native_tokens_prompt: input, native_tokens_completion: output, total_tokens: input + output, total_cost: '__COST__' } };
  return JSON.stringify(body).replace('"__COST__"', costLexemeFor(charge));
}

/** Ordinary observation: the compiled normalizer output, returned unmodified. */
export async function buildOrdinaryObservation({ phase, recipe, ...o }) {
  const { normalizeCompletion } = await inferenceDist('providers/openrouter/normalize.js');
  const body = synthesizeCompletionBody({
    phase, id: o.externalId, input: o.input, output: o.output, charge: o.charge, invalidContent: o.invalidContent,
    omitCost: o.partial === true, omitId: o.missingMetering === true, omitUsage: o.missingMetering === true, canary: o.canary ?? null,
  });
  o.onSource?.(body); // the exact source response is inspected by the caller (never stored)
  return normalizeCompletion(body, null, phase, recipe);
}

/**
 * Deadline gate over the exact exposed methods of a runtime/operator port. Checks BEFORE invocation (sync throw for a sync method,
 * rejection for an AsyncFunction), then calls the original receiver and returns its value untouched: a sync `consumePermit` keeps its
 * sync return and nothing is ever thrown after the call returned, so a permit or receipt is never lost.
 */
export function guardFixturePort(ctx, port) {
  if (port === null || (typeof port !== 'object' && typeof port !== 'function')) return port;
  // IF-E1-23 T01: a fresh facade, never a Proxy over the original. The production factories return a frozen object of own data-property
  // methods; a Proxy `get` trap may not substitute a value for a non-configurable, non-writable own data property (invariant TypeError).
  // Copy every own descriptor onto a new object with the original prototype and replace only function-valued data descriptors.
  const facade = Object.create(Object.getPrototypeOf(port));
  for (const key of Reflect.ownKeys(port)) {
    const desc = Object.getOwnPropertyDescriptor(port, key);
    if (typeof desc.value === 'function') {
      const original = desc.value;
      const isAsync = original.constructor?.name === 'AsyncFunction';
      desc.value = (...args) => {
        try { ctx.checkpoint?.(); } catch (e) { if (isAsync) return Promise.reject(e); throw e; }
        return Reflect.apply(original, port, args);
      };
    }
    Object.defineProperty(facade, key, desc);
  }
  return Object.isFrozen(port) ? Object.freeze(facade) : facade;
}

/** deps: { fetchCounter:{post():Promise<void>,count():number}, sourceSha?, sleep? } */
export function createSqlHarness(deps) {
  return makeSqlHarness(deps, false);
}

/** Isolated SYNTHETIC-issuer composition (distinct-issuer uniqueness case only; fixture-issuer-b is not producible by the normalizer). */
export function syntheticIssuerHarness(deps) {
  return makeSqlHarness(deps, true);
}

function makeSqlHarness(deps, synthetic) {
  if (typeof deps?.fetchCounter?.post !== 'function' || typeof deps.fetchCounter.count !== 'function') throw fail('adapter-missing');
  const nativeDeps = deps.native ?? null;
  if (nativeDeps !== null) {
    if (synthetic) throw fail('native-synthetic-forbidden');
    for (const k of ['namespaceId', 'namespaceName']) if (typeof nativeDeps[k] !== 'string' || nativeDeps[k] === '') throw fail('adapter-missing');
    for (const k of ['verifyAdmission', 'verifyTerminal']) if (typeof nativeDeps[k] !== 'function') throw fail('adapter-missing');
  }
  const cache = new WeakMap();
  const harness = (ctx) => { let p = cache.get(ctx); if (!p) { p = build(ctx); cache.set(ctx, p); } return p; };
  async function build(ctx) {
    // IF-E1-22 2: every fixture-initiated runtime/operator port (ordinary, unproved, fresh, fault, recording, wrong-role/OID probes) is
    // entered through the deadline gate; production code is untouched and an in-flight call keeps its actual permit/receipt result.
    const { createUsageCustody: rawCreateUsageCustody } = usageCustodyRuntime();
    const { createUsageCustodyOperator: rawCreateUsageCustodyOperator } = usageCustodyOperator();
    const createUsageCustody = (...a) => guardFixturePort(ctx, rawCreateUsageCustody(...a));
    const createUsageCustodyOperator = (...a) => guardFixturePort(ctx, rawCreateUsageCustodyOperator(...a));
    const A = usageCustodyAuthority();
    const { sha256CanonicalJson } = usageCustodyEncoding();
    const { sql } = await import('drizzle-orm');
    const db = await import('@offscreen/db');
    const sleep = deps.sleep ?? sleepMs;
    const rows = (r) => (Array.isArray(r?.rows) ? r.rows : []);
    const dbNow = async () => Number(new Date((await ctx.q('SELECT clock_timestamp() AS t'))[0].t));
    let disposed = false;
    const syntheticTerminals = new Map();
    // Unique nonsecret canary: introduced into deliberately invalid-content fake responses BEFORE real normalization.
    const canary = deps.canary ?? `canary-${randomUUID()}`;
    const sourceProof = [];
    const tupleOf = (n) => JSON.stringify([n.namespaceId, n.namespaceName, n.workflowId, n.runNativeId, n.workflowType, n.taskQueue]);
    const target = {
      databaseName: ctx.owned.database, databaseOid: ctx.owned.databaseOid, runtimeRole: RUNTIME_ROLE, operatorRole: OPERATOR_ROLE,
      grantIssuerId: 'fixture-issuer', namespaceName: nativeDeps?.namespaceName ?? 'fixture-ns', namespaceId: nativeDeps?.namespaceId ?? NS_ID,
    };
    const realRoute = await buildE1RouteAuthority(await dbNow());
    const syntheticRoute = deriveSyntheticIssuerRoute(realRoute);
    const route = synthetic ? syntheticRoute : realRoute;
    const lane = async () => (await ctx.q(`SELECT mode, stopped, revision, activation_receipt a FROM inference_paid_lane WHERE id='primary'`))[0];
    // The exact frozen owned verifier; absent witness => unproved (never positive) for non-effect inspection, refused for effects.
    const frozenVerifier = () => { try { return frozenLegacyVerifierFor(ctx.owned); } catch { return () => ({ kind: 'unproved' }); } };
    const authorityFor = async (role) => {
      const l = await lane();
      return {
        target, role, route,
        fixtureActivation: l.a ? { runId: l.a.runId, sourceSha: l.a.sourceSha, verifiedEvidenceDigest: l.a.verifiedEvidenceDigest } : null,
        verifyAdmission: async (intent) => {
          const b = (await ctx.q('SELECT grant_revision, approval_hash FROM inference_grant_binding WHERE operation_id=$1', [intent.operationId]))[0];
          if (!b) throw fail('binding-missing');
          // Native mode: real live Temporal admission (namespace + exact RUNNING Run) before any evidence is returned.
          if (nativeDeps) await nativeDeps.verifyAdmission(intent);
          return { native: intent.native, operationId: intent.operationId, ownerId: intent.ownerId, accountId: intent.accountId, runId: intent.runId, storyId: intent.storyId,
            purpose: intent.purpose, recipeId: intent.recipeId, grantId: intent.grantId, grantRevision: b.grant_revision, approvalHash: b.approval_hash,
            admissionHash: intent.admissionHash, dispatchMode: 'unheld-guarded-fixture' };
        },
        verifyTerminal: async (binding) => (nativeDeps ? nativeDeps.verifyTerminal(binding) : (syntheticTerminals.get(tupleOf(binding)) ?? null)),
        verifyLegacyFact: frozenVerifier(),
      };
    };
    const closers = [];
    let runtimeCustody; let operatorCustody; let verifyLegacyFact = (() => ({ kind: 'unproved' }));
    const getRuntime = async (database) => {
      if (database) return createUsageCustody(database, await authorityFor('runtime'));
      if (!runtimeCustody) { const d = ctx.database('runtime'); closers.push(() => d.close?.()); runtimeCustody = createUsageCustody(d, await authorityFor('runtime')); }
      return runtimeCustody;
    };
    // Positive lookup path: real createStoredClaimLookup over an injected fixture transport (no network). The transport
    // refuses (lookup-not-enabled) unless reconcileViaLookup installs a responder for exactly one reconcile.
    let lookupResponder = null;
    const lookupLog = [];
    const lookupTransport = async (request) => {
      ctx.checkpoint?.();
      lookupLog.push({ url: request.url });
      if (typeof lookupResponder !== 'function') throw fail('lookup-not-enabled');
      return lookupResponder(request);
    };
    const getOperator = async () => {
      if (!operatorCustody) {
        const { createStoredClaimLookup } = await inferenceDist('operator-lookup.js');
        const d = ctx.database('operator'); closers.push(() => d.close?.());
        operatorCustody = createUsageCustodyOperator(d, await authorityFor('operator'), createStoredClaimLookup(deps.lookupTransport ?? lookupTransport));
      }
      return operatorCustody;
    };
    const must = (r, code) => { if (r?.kind !== 'ok') throw Object.assign(fail(r?.code ? `${code}:${r.code}` : code), { custody: { kind: r?.kind ?? 'unknown', code: r?.code ?? null } }); return r.value; };
    const adminTx = (fn) => { ctx.checkpoint?.(); return ctx.adminDatabase.transaction(ADMIN_POLICY, async (tx) => { await db.acquireTransactionAdvisoryLock(tx, LEGACY_ADVISORY_LOCK_KEY); return fn(tx); }); };
    const adminExec = async (stmt) => adminTx((tx) => tx.execute(stmt));

    // ----- activation -----
    const planLegacy = async () => {
      const { planLegacyCutover } = legacyCutover();
      verifyLegacyFact = frozenLegacyVerifierFor(ctx.owned); // throws seed-witness-missing/crossed: no empty witness for effects
      const plan = await ctx.adminDatabase.transaction(ADMIN_POLICY, (tx) => planLegacyCutover(tx, verifyLegacyFact));
      if (plan.kind !== 'ok') throw fail(`plan-refused:${plan.code}`);
      return plan.value;
    };
    const ensureActive = async () => {
      if ((await lane()).mode === 'new-exclusive') {
        // Already activated (including the synthetic harness): the same owned evidence must exist and match the receipt.
        // A fixture activation receipt (fixture:true, written only by activateHistoricalFixture) must match this owned object's evidence.
        const l = await lane();
        if (l.a?.fixture === true) {
          frozenLegacyVerifierFor(ctx.owned);
          if (l.a.runId !== ctx.owned.runId || l.a.sourceSha !== ctx.owned.sourceSha) throw fail('seed-witness-crossed');
        }
      } else {
        const expectedPlan = await planLegacy();
        await activateHistoricalFixture({ owned: ctx.owned, adminDatabase: ctx.adminDatabase, verifyLegacyFact, expectedPlan });
      }
      // Instances created before activation held the unactivated authority: discard and recreate so effects use the frozen verifier.
      if (runtimeCustody || operatorCustody) { runtimeCustody = undefined; operatorCustody = undefined; }
    };

    // ----- platform policy and scope snapshots -----
    let platformReady = false; const scopeRevisions = new Map(); const scopeDefs = new Map(); const scopeRetired = new Map();
    // `retired` is the canonical prior tombstone list (exact persisted markers); a publication never drops, restamps or mutates one.
    const snapshotOf = (scope, scopeKey, revision, definitions, retired = []) => ({ schemaVersion: 1, scope, scopeKey, revision, definitions, retired });
    // Stable definition ids: a changed definition's version is incremented exactly once over the previously
    // published one; an unchanged definition is republished byte-identical (same version).
    const publish = async (scope, scopeKey, definitions) => {
      const op = await getOperator();
      const key = `${scope}\u0000${scopeKey}`;
      const prev = scopeRevisions.get(key) ?? null;
      const revision = (prev ?? 0) + 1;
      const evolved = evolveScopeDefinitions(scopeDefs.get(key), definitions);
      const r = await op.publishScopeSnapshot({ scope, scopeKey, expectedRevision: prev, snapshot: snapshotOf(scope, scopeKey, revision, evolved, scopeRetired.get(key) ?? []) });
      must(r, 'publish-scope');
      scopeRevisions.set(key, revision); scopeDefs.set(key, evolved);
    };
    const platformDefs = (cap) => [def('plat-money', 'platform', 'microusd', cap), def('plat-req', 'platform', 'requests', 1000), def('plat-input', 'platform', 'input_tokens', 50_000_000), def('plat-gen', 'platform', 'generated_tokens', 50_000_000)];
    // history-projection special initialization (IF-E1-18 T06): the inherited profile keeps platformDefs(100000) (plat-money v1) and the
    // independently published scope snapshot carries plat-history-money (distinct id, 3-day rolling) INSTEAD OF the scope's plat-money.
    const HISTORY_BUDGET_ID = 'plat-history-money';
    const HISTORY_INHERITED_CAP = 100_000;
    const historyDefs = (cap) => [def(HISTORY_BUDGET_ID, 'platform', 'microusd', cap, 1, { kind: 'rolling', durationSeconds: 259_200 }), ...platformDefs(cap).slice(1)];
    let historyProjectionActive = false;
    const ensurePlatform = async (cap = PLATFORM_HEADROOM_MICROUSD, historyProjection = false) => {
      if (platformReady) { if (historyProjection) throw fail('history-projection-not-fresh'); return; }
      const existing = Number((await ctx.q('SELECT count(*)::int c FROM storyteller_current_platform_policy WHERE enabled'))[0].c);
      if (historyProjection) {
        const total = Number((await ctx.q('SELECT count(*)::int c FROM storyteller_current_platform_policy'))[0].c);
        const pointers = Number((await ctx.q(`SELECT count(*)::int c FROM usage_budget_scope_current WHERE scope='platform'`))[0].c);
        if (total !== 0 || pointers !== 0 || scopeRevisions.size !== 0) throw fail('history-projection-not-fresh');
      }
      if (existing === 0) {
        const id = randomUUID();
        const entry = (r) => ({ route: r.routeId, provider: r.provider, model: r.model, priceVersion: r.priceVersion, fundingModes: ['prepaid'], executionPolicyDigest: r.executionPolicyDigest, sourceDigest: r.sourceDigest });
        const profile = { ...profileBase('fixture-platform.v1', [realRoute.routeId, syntheticRoute.routeId]), windows: platformDefs(historyProjection ? HISTORY_INHERITED_CAP : cap) };
        const routeMap = { schemaVersion: 1, revision: 1, routes: [entry(realRoute), entry(syntheticRoute)] };
        await ctx.q('INSERT INTO storyteller_current_platform_policy (id, revision, profile, route_map, enabled) VALUES ($1,1,$2::jsonb,$3::jsonb,true)', [id, JSON.stringify(profile), JSON.stringify(routeMap)]);
        await publish('platform', 'platform', historyProjection ? historyDefs(cap) : platformDefs(cap));
        if (historyProjection) historyProjectionActive = true;
      } else {
        // Exact persisted snapshot (revision and definitions), never a fabricated platformDefs(cap) assumption.
        const cur = (await ctx.q(`SELECT c.revision, r.snapshot FROM usage_budget_scope_current c JOIN usage_budget_scope_revision r ON r.scope=c.scope AND r.scope_key=c.scope_key AND r.revision=c.revision WHERE c.scope='platform' AND c.scope_key='platform'`))[0];
        if (cur) {
          if (!Array.isArray(cur.snapshot?.definitions)) throw fail('persisted-scope-invalid');
          scopeRevisions.set('platform\u0000platform', Number(cur.revision)); scopeDefs.set('platform\u0000platform', cur.snapshot.definitions); scopeRetired.set('platform\u0000platform', Array.isArray(cur.snapshot.retired) ? cur.snapshot.retired : []);
        }
      }
      platformReady = true;
    };

    // ----- scenarios -----
    const scenarios = [];
    const newScenario = async (opts = {}) => {
      await ensureActive();
      await ensurePlatform(opts.platformCap ?? PLATFORM_HEADROOM_MICROUSD, opts.historyProjection === true);
      // The special history-projection segment never uses the generic platform cap publication (its snapshot is owned by publishHistoryProjectionCap).
      if (opts.platformCap && !opts.historyProjection && !historyProjectionActive && platformReady && scopeDefs.get('platform\u0000platform')?.[0]?.limit !== String(opts.platformCap)) await publishCap(null, { scope: 'platform', cap: opts.platformCap });
      const base = opts.share ?? null;
      const userId = base?.userId ?? randomUUID(); const accountId = base?.accountId ?? randomUUID(); const runId = base?.runId ?? randomUUID();
      if (!base) {
        await ctx.q(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1,'IF-E1',$2,true,now(),now())`, [userId, `${userId}@example.test`]);
        await ctx.q('INSERT INTO storyteller_funding (id, limit_microusd, stopped, verified_at) VALUES ($1,$2,false,now())', [accountId, opts.exhaustOneEntry ? 1000 : (opts.accountLimit ?? 200000)]);
        await ctx.q('INSERT INTO storyteller_run (id, account_id, limit_microusd, max_attempts, enabled) VALUES ($1,$2,$3,20,true)', [runId, accountId, opts.runLimit ?? 200000]);
        const variant = opts.scopeVariant ?? 'normal';
        if (variant !== 'missing') {
          const window = opts.window?.kind === 'rolling' ? { kind: 'rolling', durationSeconds: opts.window.durationSeconds ?? 1 } : opts.window?.kind === 'fixed' ? { kind: 'fixed', anchorUtc: '2020-01-01T00:00:00.000Z', durationSeconds: 5 } : rolling;
          await publish('account', accountId, variant === 'empty' ? [] : [def('acct-money', 'account', 'microusd', opts.accountCap ?? 50_000, 1, window)]);
        }
      }
      const recipeId = opts.recipeId ?? 'read-then-result.v1';
      if (recipeId !== 'direct.v1' && recipeId !== 'read-then-result.v1') throw fail('recipe-invalid');
      const grantId = randomUUID(); const operationId = randomUUID();
      if (opts.replaceGrant && base) await ctx.q('UPDATE storyteller_current_owner_grant SET enabled=false, revoked_at=now() WHERE run_id=$1 AND revoked_at IS NULL', [runId]);
      const expiresAtMs = (await dbNow()) + 600_000;
      const grantRow = { id: grantId, revision: 1, userId, accountId, runId, requestedRoute: route.routeId, requestedFundingMode: 'prepaid', operatorId: target.grantIssuerId, noExpiry: false, expiresAt: new Date(expiresAtMs).toISOString(), enabled: true, revokedAt: null };
      const binding = { operationId, grantId, grantRevision: 1, ownerId: userId, accountId, runId, purpose: 'fixture-purpose', routeId: route.routeId, recipeId, storyId: null, expiresAt: new Date(expiresAtMs), approvalHash: '', approvalIdentity: '' };
      const hash = A.computeGrantApprovalHash(A.buildGrantApprovalTuple({ binding, grant: grantRow, route }));
      await ctx.q(`INSERT INTO storyteller_current_owner_grant (id, revision, user_id, account_id, run_id, entitlement_profile, enabled, no_expiry, expires_at, requested_route, requested_funding_mode, operator_id, approval_identity)
        VALUES ($1,1,$2,$3,$4,$5::jsonb,true,false,$6,$7,'prepaid',$8,$9)`, [grantId, userId, accountId, runId, JSON.stringify({ ...profileBase('fixture-entitlement.v1', [route.routeId]), windows: [] }), new Date(expiresAtMs), route.routeId, target.grantIssuerId, A.approvalIdentityFromHash(hash)]);
      const s = { operationId, grantId, userId, accountId, runId, ownerId: userId, recipeId, expiresAtMs, deadlineMs: null, deadlineOffsetMs: opts.deadlineMs ?? 150_000, native: null, attempts: new Map() };
      // Native mode: no fabricated Run; h.open(s,{nativeRun}) binds the acknowledged Run (unbound open refuses).
      s.native = nativeDeps ? null : { namespaceId: NS_ID, namespaceName: 'fixture-ns', workflowId: `wf-${operationId}`, runNativeId: `run-${operationId}`, workflowType: 'typedInferenceMission', taskQueue: 'if-e1-typed-fixture' };
      scenarios.push(s);
      return s;
    };
    // Real operator publishScopeSnapshot with a definition whose window period changes under an existing id
    // (scope-policies.ts definitionsCompatible -> 'invalid-history'); pointer must not move.
    const publishIncompatibleRevision = async (s) => {
      const key = `account\u0000${s.accountId}`;
      const prev = scopeRevisions.get(key); const current = scopeDefs.get(key);
      if (!prev || !current?.[0]) throw fail('scope-not-published');
      const pointer = async () => Number((await ctx.q(`SELECT revision FROM usage_budget_scope_current WHERE scope='account' AND scope_key=$1`, [s.accountId]))[0].revision);
      const before = await pointer();
      const changed = [{ ...current[0], window: { kind: 'rolling', durationSeconds: 3600 } }];
      const result = await (await getOperator()).publishScopeSnapshot({ scope: 'account', scopeKey: s.accountId, expectedRevision: prev, snapshot: snapshotOf('account', s.accountId, prev + 1, changed, scopeRetired.get(key) ?? []) });
      return { result, before, after: await pointer(), knownRevision: prev };
    };
    const publishCap = async (s, { scope, cap }) => {
      const scopeKey = scope === 'platform' ? 'platform' : s.accountId;
      if (scope === 'platform') await publish('platform', 'platform', platformDefs(cap));
      else await publish('account', scopeKey, [def('acct-money', 'account', 'microusd', cap)]);
    };

    // IF-E1-19 T03: exact persisted scope state (pointer, every immutable revision row as bytes, latest snapshot and its DB effective_at).
    const scopeState = async (scope, scopeKey) => {
      const cur = (await ctx.q('SELECT revision FROM usage_budget_scope_current WHERE scope=$1 AND scope_key=$2', [scope, scopeKey]))[0] ?? null;
      const revisions = (await ctx.q('SELECT to_jsonb(r)::text j FROM usage_budget_scope_revision r WHERE r.scope=$1 AND r.scope_key=$2 ORDER BY r.revision', [scope, scopeKey])).map((r) => r.j);
      const latest = cur ? (await ctx.q('SELECT r.snapshot, r.effective_at FROM usage_budget_scope_revision r WHERE r.scope=$1 AND r.scope_key=$2 AND r.revision=$3', [scope, scopeKey, Number(cur.revision)]))[0] ?? null : null;
      return { revision: cur ? Number(cur.revision) : null, revisions, snapshot: latest?.snapshot ?? null, effectiveAtMs: latest ? Number(new Date(latest.effective_at)) : null };
    };
    // Submits an exact caller-built snapshot through the REAL operator (no raw scope writes). The caller supplies the whole definitions/retired
    // lists, so negatives can be exact; the fixture caches are re-read from the persisted rows only on success (canonical prior markers kept).
    const submitScope = async (scope, scopeKey, { definitions, retired = [], expectedRevision, revision } = {}) => {
      const key = `${scope}\u0000${scopeKey}`;
      const before = await scopeState(scope, scopeKey);
      const expected = expectedRevision === undefined ? before.revision : expectedRevision;
      const next = revision ?? (expected ?? 0) + 1;
      const result = await (await getOperator()).publishScopeSnapshot({ scope, scopeKey, expectedRevision: expected, snapshot: snapshotOf(scope, scopeKey, next, definitions, retired) });
      if (result?.kind === 'ok') {
        const after = await scopeState(scope, scopeKey);
        if (!Array.isArray(after.snapshot?.definitions)) throw fail('persisted-scope-invalid');
        scopeRevisions.set(key, after.revision); scopeDefs.set(key, after.snapshot.definitions); scopeRetired.set(key, Array.isArray(after.snapshot.retired) ? after.snapshot.retired : []);
      }
      return result;
    };

    // Fixture-only operator over the same owned database and target whose legacy-fact verifier is unproved. It never replaces the cached
    // positive operator or the frozen witness; its database handle is registered with the owned closers. Role enforcement is unchanged.
    const submitScopeUnproved = async (scope, scopeKey, { definitions, retired = [], expectedRevision, revision } = {}) => {
      const { createStoredClaimLookup } = await inferenceDist('operator-lookup.js');
      const d = ctx.database('operator'); closers.push(() => d.close?.());
      const authority = { ...(await authorityFor('operator')), verifyLegacyFact: () => ({ kind: 'unproved' }) };
      const unproved = createUsageCustodyOperator(d, authority, createStoredClaimLookup(deps.lookupTransport ?? lookupTransport));
      const before = await scopeState(scope, scopeKey);
      const expected = expectedRevision === undefined ? before.revision : expectedRevision;
      const next = revision ?? (expected ?? 0) + 1;
      return unproved.publishScopeSnapshot({ scope, scopeKey, expectedRevision: expected, snapshot: snapshotOf(scope, scopeKey, next, definitions, retired) });
    };

    // Exactly two sequential publications over the exact persisted/cached snapshot: only plat-history-money's limit changes
    // (rev1/v1 cap 40030 -> rev2/v2 cap 40029 -> rev3/v3 cap 40030). Inherited profile and every other definition stay byte-identical.
    const publishHistoryProjectionCap = async (cap) => {
      if (!historyProjectionActive) throw fail('history-projection-not-initialized');
      const key = 'platform\u0000platform';
      const prevRevision = scopeRevisions.get(key); const prevDefs = scopeDefs.get(key);
      const expected = { 2: 40029, 3: 40030 }[(prevRevision ?? 0) + 1];
      if (!Number.isSafeInteger(cap) || cap !== expected) throw fail('history-projection-sequence-invalid');
      const target = prevDefs.find((d) => d.id === HISTORY_BUDGET_ID);
      if (!target) throw fail('history-projection-snapshot-invalid');
      await publish('platform', 'platform', prevDefs.map((d) => (d.id === HISTORY_BUDGET_ID ? { ...d, limit: String(cap) } : d)));
      const stored = (await ctx.q(`SELECT r.revision, r.snapshot FROM usage_budget_scope_revision r WHERE r.scope='platform' AND r.scope_key='platform' AND r.revision=$1`, [prevRevision + 1]))[0];
      const sd = stored?.snapshot?.definitions;
      if (!Array.isArray(sd)) throw fail('history-projection-snapshot-invalid');
      const changed = sd.find((d) => d.id === HISTORY_BUDGET_ID);
      const others = (xs) => JSON.stringify(xs.filter((d) => d.id !== HISTORY_BUDGET_ID));
      if (changed?.limit !== String(cap) || changed.version !== prevRevision + 1 || others(sd) !== others(prevDefs) || sd.length !== prevDefs.length) throw fail('history-projection-snapshot-invalid');
      const pointer = Number((await ctx.q(`SELECT revision FROM usage_budget_scope_current WHERE scope='platform' AND scope_key='platform'`))[0].revision);
      if (pointer !== prevRevision + 1) throw fail('history-projection-pointer-invalid');
      return { revision: pointer, version: changed.version, limit: Number(changed.limit) };
    };
    // Actual stored rows for the exact-plan proof: the operation's persisted positive plan and an immutable stored platform revision.
    const storedPlanOf = async (s) => {
      const r = (await ctx.q('SELECT plan FROM inference_operation WHERE id=$1', [s.operationId]))[0];
      if (!r?.plan || !Array.isArray(r.plan.entries)) throw fail('stored-plan-missing');
      return r.plan;
    };
    const storedPlatformSnapshot = async (revision) => {
      const r = (await ctx.q(`SELECT snapshot FROM usage_budget_scope_revision WHERE scope='platform' AND scope_key='platform' AND revision=$1`, [revision]))[0];
      if (!r?.snapshot) throw fail('stored-snapshot-missing');
      return r.snapshot;
    };
    // Real authority.ts resolver over exact stored inputs; scopeSnapshots replace ONLY the platform snapshot by the supplied stored revision.
    const resolvePlanWithPlatformSnapshot = async (s, platformRevision) => {
      const plan = await storedPlanOf(s);
      const platform = await storedPlatformSnapshot(platformRevision);
      if (!plan.scopeSnapshots.some((x) => x.scope === 'platform')) throw fail('stored-plan-invalid');
      return A.resolveAllocationPlanFromAuthority({
        classification: plan.classification, policy: plan.policy, grant: plan.grant, envelope: plan.envelope,
        scopeSnapshots: plan.scopeSnapshots.map((x) => (x.scope === 'platform' ? platform : x)),
      });
    };

    const opOf = (s, o) => o.custody ?? null;
    const custodyFor = async (o = {}) => o.custody ?? (await getRuntime());
    // Lane discipline: the production lane admits one active operation (inference_operation_lane_active). Before an unrelated
    // admission, an operation that is proven unused (attempts only reserved/unsent) or fully settled is closed through the real
    // closure port. An operation retaining unresolved exposure is NEVER closed, released, reset or stopped-cleared here: the case
    // sequence is wrong (such a scenario must be terminal in its fixture or use a separate owned fixture) and the run says so.
    const releaseLane = async (except = null) => {
      if (nativeDeps) return;
      const active = await ctx.q(`SELECT id FROM inference_operation WHERE state IN ('open','held','uncertain') ORDER BY id`);
      for (const row of active) {
        if (except && row.id === except.operationId) continue;
        const held = scenarios.find((x) => x.operationId === row.id);
        if (!held) throw fail('lane-held-foreign');
        const states = (await ctx.q('SELECT state FROM inference_attempt WHERE operation_id=$1', [row.id])).map((r) => r.state);
        if (laneDisposition(states) !== 'release') throw Object.assign(fail('lane-held-unresolved'), { operationId: row.id });
        await declareSyntheticTerminal(held);
        const closed = await closeOperation(held, { reason: 'terminal' });
        if (closed?.kind !== 'ok') throw Object.assign(fail('lane-close-refused'), { operationId: row.id });
      }
    };
    const open = async (s, o = {}) => {
      if (o.recipeId !== undefined && o.recipeId !== s.recipeId) throw fail('recipe-mismatch');
      if (!o.second) await releaseLane(s);
      if (nativeDeps) {
        const r = o.nativeRun;
        if (typeof r?.workflowId !== 'string' || typeof r?.runId !== 'string' || r.workflowId === '' || r.runId === '') throw fail('native-run-required');
        s.native = { namespaceId: target.namespaceId, namespaceName: target.namespaceName, workflowId: r.workflowId, runNativeId: r.runId, workflowType: 'typedInferenceMission', taskQueue: 'if-e1-typed-fixture' };
      }
      const op = await getOperator();
      const bound = await op.bindGrant({ operationId: s.operationId, grantId: s.grantId, ownerId: s.ownerId, accountId: s.accountId, runId: s.runId, purpose: 'fixture-purpose', recipeId: s.recipeId, storyId: null, routeId: route.routeId });
      if (!o.second) must(bound, 'bind-grant');
      s.deadlineMs ??= (await dbNow()) + s.deadlineOffsetMs;
      const intent = { operationId: s.operationId, grantId: s.grantId, ownerId: s.ownerId, accountId: s.accountId, runId: s.runId, storyId: null, purpose: 'fixture-purpose', recipeId: s.recipeId, routeId: route.routeId, deadlineMs: s.deadlineMs, native: s.native, admissionHash: sha(`admission:${s.operationId}`) };
      const evidence = await (await authorityFor('runtime')).verifyAdmission(intent);
      const c = await custodyFor(o);
      o.arm?.();
      return c.openOperation(intent, evidence);
    };
    const nativeFor = (s, ordinal) => ({ ...s.native, activityId: `act-${ordinal}`, nativeAttempt: 1, activityType: 'invokeModel', isLocal: false, inWorkflow: true });
    const wireFor = (s, ordinal, mismatch = false) => ({ wireHash: sha(`wire-${s.operationId}-${ordinal}${mismatch ? '-x' : ''}`), wireBytes: 512, phase: (s.recipeId === 'direct.v1' || ordinal === 2) ? 'terminal' : 'tool', routeHash: route.routeHash });
    const reserveRequest = (s, ordinal, o = {}) => ({ native: nativeFor(s, o.distinctActivity ? ordinal + 100 : ordinal), wire: wireFor(s, ordinal, o.wireMismatch) });
    const reserve = async (s, ordinal, o = {}) => {
      const c = await custodyFor(o);
      const req = reserveRequest(s, ordinal, o);
      const inv = must(await c.resolveInvocation(req.native), 'resolve');
      o.arm?.();
      const out = must(await c.reserveAttempt(req.native, req.wire, inv.revision), 'reserve');
      if (out.kind !== 'reserved') return { attemptId: out.attemptId ?? s.attempts.get(ordinal)?.attemptId, terminal: out };
      const a = { attemptId: out.reservation.attemptId, reservation: out.reservation, handle: out.liveHandle, ordinal, wire: req.wire, native: req.native, custody: c, permit: null, receipt: null };
      s.attempts.set(ordinal, a);
      return a;
    };
    const dispatch = async (s, a, o = {}) => {
      const c = o.custody ?? a.custody;
      const budget = { activityDeadlineMs: (await dbNow()) + 60_000, monotonicRemainingMs: 60_000, signal: new AbortController().signal };
      o.arm?.();
      a.permit = must(await c.authorizeDispatch(a.handle, budget), 'dispatch');
      return a;
    };
    const post = async (s, a, o = {}) => {
      const permit = a.permit ?? o.permit; if (!permit) throw fail('no-permit');
      ctx.checkpoint?.(); // before consume (the guarded port also checks); the receipt is retained on the attempt once consumed
      a.receipt = must(await a.custody.consumePermit(permit, a.wire), 'consume-permit');
      ctx.checkpoint?.(); // before the fake fetch counter: no new fake-provider effect after the deadline
      await deps.fetchCounter.post();
      return a.receipt;
    };
    // Synthetic (isolated harness only): canonical facts built directly, flagged synthetic; never from the normalizer.
    const syntheticObservation = (a, o) => {
      ctx.checkpoint?.(); // synthetic fake effect: never after the deadline
      const usage = { inputTokens: 78000, generatedTokens: 500, totalTokens: 78500, reasoningTokens: null, cachedRead: null, cachedWrite: null, costLexeme: '0.012', chargedMicrousd: '12000', calculatedMicrousd: null };
      const facts = { ...usage, issuer: SYNTHETIC_ISSUER, externalGenerationId: o.externalId, reportedModel: 'openai/gpt-4o-mini', reportedProvider: 'OpenAI' };
      const content = a.wire.phase === 'tool' ? [{ type: 'tool-call', toolCallId: 'call_1', toolName: 'read_source', input: '{"id":"src-1"}' }] : [{ type: 'text', text: '{"answer":"ok"}' }];
      return { kind: 'known-valid', facts, result: { phase: a.wire.phase, content, finishReason: a.wire.phase === 'tool' ? 'tool-calls' : 'stop', usage } };
    };
    const observation = async (s, a, o) => {
      if (synthetic) {
        if (typeof o.externalId !== 'string') throw fail('synthetic-external-id-required');
        return syntheticObservation(a, o);
      }
      if (o.issuer !== undefined) throw fail('ordinary-issuer-override-forbidden');
      return buildOrdinaryObservation({ phase: a.wire.phase, recipe: s.recipeId, canary, onSource: (body) => { if (o.invalidContent === true) sourceProof.push({ containsCanary: body.includes(canary), phase: a.wire.phase }); }, ...o });
    };
    const settle = async (s, a, o = {}) => {
      if (!a.receipt) await post(s, a, o);
      const ob = await observation(s, a, o);
      const evidence = { transport: 'completion', wireHash: a.wire.wireHash, attemptId: a.attemptId, observationDigest: sha256CanonicalJson({ observation: ob, attemptId: a.attemptId, wireHash: a.wire.wireHash, transport: 'completion' }) };
      const c = o.custody ?? a.custody;
      o.arm?.();
      return c.finishAttempt(a.receipt, ob, evidence);
    };
    const declareSyntheticTerminal = async (s) => {
      if (nativeDeps) throw fail('synthetic-terminal-forbidden-in-native');
      const n = s.native;
      const native = { namespaceId: n.namespaceId, namespaceName: n.namespaceName, workflowId: n.workflowId, runNativeId: n.runNativeId, workflowType: n.workflowType, taskQueue: n.taskQueue };
      const tuple = tupleOf(native);
      const entry = { native, status: 'completed', observedAtMs: await dbNow(), evidenceDigest: sha(`fixture-synthetic-terminal:${tuple}`) };
      syntheticTerminals.set(tuple, entry);
      return { synthetic: true, tuple, evidenceDigest: entry.evidenceDigest };
    };
    // terminal -> runtime closeOperation (fixture-synthetic terminal registry); deadline -> operator closeAbandonedOperation.
    const buildCloseRequest = async (s, o = {}) => {
      const reason = o.reason ?? 'terminal';
      if (reason !== 'terminal' && reason !== 'deadline') throw fail('close-reason-invalid');
      const expectedRevision = o.repeat && s.lastClose ? s.lastClose.expectedRevision : o.expectedRevision ?? Number((await ctx.q('SELECT revision FROM inference_operation WHERE id=$1', [s.operationId]))[0].revision);
      return Object.freeze({ operationId: s.operationId, native: s.native, accountId: s.accountId, runId: s.runId, expectedRevision, reason });
    };
    // o.request: send a request captured earlier verbatim (stale or current).
    const closeOperation = async (s, o = {}) => {
      const request = o.request ?? await buildCloseRequest(s, o);
      s.lastClose = request;
      o.arm?.();
      if (request.reason === 'deadline') return (await getOperator()).closeAbandonedOperation(request);
      return (await custodyFor(o)).closeOperation(request);
    };
    ctx.registry?.register('harness', 'custody-ports', () => dispose());
    const dispose = async () => {
      if (disposed) return;
      disposed = true;
      const pending = closers.splice(0);
      runtimeCustody = null; operatorCustody = null; lookupResponder = null;
      for (const c of pending) await c?.();
    };
    // disarmed: identical operation with the fault never armed (comparison control).
    const withLostCommit = async (s, fn, { disarmed = false } = {}) => {
      let armed = false; let threw = false; let result; let code = null; let outcome = null;
      const pool = ctx.pool('runtime');
      const fault = createFaultDatabase({ pool, registry: ctx.registry, afterCommit: () => { if (armed) { armed = false; throw new Error('lost-commit-ack'); } } });
      try {
        const custody = createUsageCustody(fault, await authorityFor('runtime'));
        result = await fn({ custody, arm: () => { if (!disarmed) armed = true; } });
        if (result && typeof result.kind === 'string') outcome = { kind: result.kind, code: result.code ?? null };
      } catch (e) { threw = true; code = e?.code ?? 'error'; outcome = e?.custody ?? null; } finally { await fault.close().catch(() => {}); }
      return { threw, code, outcome, fired: fault.fired, disarmed, result };
    };
    const freshCustody = async () => { const d = ctx.database('runtime'); closers.push(() => d.close?.()); return createUsageCustody(d, await authorityFor('runtime')); };
    const mutateAuthorityUnderLock = async (s, kind) => {
      if (kind === 'stop') return adminExec(sql`UPDATE storyteller_funding SET stopped=true WHERE id=${s.accountId}`);
      if (kind === 'grant-revoke') return adminExec(sql`UPDATE storyteller_current_owner_grant SET enabled=false, revoked_at=now() WHERE id=${s.grantId}`);
      // Real compatible cap reduction (20000 < the 39630 envelope): stable id, version incremented once, publication must succeed.
      if (kind === 'scope-revoke') return publishCap(s, { scope: 'account', cap: 20000 });
      throw fail('unknown-mutation');
    };
    const advisoryWaiting = async (pid, granted) => {
      const r = await ctx.q(`SELECT granted FROM pg_locks WHERE locktype='advisory' AND pid=$1 AND classid::bigint=0 AND objid::bigint=$2 AND objsubid=1`, [pid, LEGACY_ADVISORY_LOCK_KEY]);
      return r.some((x) => x.granted === granted);
    };
    const raceState = async (s, a) => {
      const op = (await ctx.q('SELECT state, revision::text rev, pending_microusd::text p, unallocated_microusd::text u FROM inference_operation WHERE id=$1', [s.operationId]))[0];
      const at = (await ctx.q('SELECT state, revision::text rev, (dispatch_hash IS NOT NULL) dispatched FROM inference_attempt WHERE id=$1', [a.attemptId]))[0];
      const w = await ctx.q(`SELECT scope, budget_id, actual_quantity::text a, pending_quantity::text p, unallocated_quantity::text u, released_quantity::text rel FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' ORDER BY scope, budget_id`, [s.operationId]);
      const f = (await ctx.q('SELECT reserved_microusd::text r, settled_microusd::text s FROM storyteller_funding WHERE id=$1', [s.accountId]))[0];
      const r = (await ctx.q('SELECT reserved_microusd::text r, settled_microusd::text s FROM storyteller_run WHERE id=$1', [s.runId]))[0];
      return { op, at, w, f, r };
    };
    // Observed close/dispatch race over two actor sessions (own recording DB and own custody instance each). The reserve
    // handle is minted by the dispatch actor's own custody instance and consumed only by it. The close request, its
    // expectedRevision and the dispatch budget are captured from the settled pre-race state before either transaction starts.
    const raceCloseDispatch = async (s, order) => {
      if (order !== 'close-first' && order !== 'dispatch-first') throw fail('race-order-invalid');
      await declareSyntheticTerminal(s);
      const log = createContentionLog();
      const make = async (actor) => {
        const rec = createRecordingDatabase({ pool: ctx.pool('runtime'), actor, log, registry: ctx.registry });
        return { ...rec, custody: createUsageCustody(rec, await authorityFor('runtime')) };
      };
      const closer = await make('close'); const dispatcher = await make('dispatch');
      try {
        const a = await reserve(s, 1, { custody: dispatcher.custody });
        if (!a.handle) throw fail('race-reserve-failed');
        const closeRequest = await buildCloseRequest(s, { reason: 'terminal' });
        const budget = { activityDeadlineMs: (await dbNow()) + 60_000, monotonicRemainingMs: 60_000, signal: new AbortController().signal };
        const pre = await raceState(s, a);
        const fetchBefore = deps.fetchCounter.count();
        const winner = order === 'close-first' ? closer : dispatcher; const loser = order === 'close-first' ? dispatcher : closer;
        // close takes the custody lock twice (peek, then the mutating transaction): gate the 2nd; dispatch takes it once.
        const race = await runObservedContention({
          order, winner, loser, winnerNth: order === 'close-first' ? 2 : 1, log,
          startWinner: () => (order === 'close-first' ? closer.custody.closeOperation(closeRequest) : dispatcher.custody.authorizeDispatch(a.handle, budget)),
          startLoser: () => (order === 'close-first' ? dispatcher.custody.authorizeDispatch(a.handle, budget) : closer.custody.closeOperation(closeRequest)),
          probes: { holderGranted: (pid) => advisoryWaiting(pid, true), waiterWaiting: (pid) => advisoryWaiting(pid, false) },
        });
        const pick = (who) => { const o = (who === 'close') === (order === 'close-first') ? race.winner : race.loser; return o.status === 'fulfilled' ? { kind: o.value.kind, code: o.value.code ?? null } : { kind: 'threw', code: o.code }; };
        const dispatch = pick('dispatch'); const close = pick('close');
        const post = await raceState(s, a);
        return { order, race, closeRequest, pre, post, dispatch, close, permitsMinted: dispatch.kind === 'ok' ? 1 : 0, fetches: deps.fetchCounter.count() - fetchBefore, attempt: a };
      } finally { await closer.close().catch(() => {}); await dispatcher.close().catch(() => {}); }
    };
    // Absolute DB-clock cutoff (IF-E1-19): true only when the actual database clock is at or after cutoffMs (a rolling window excludes the
    // equality instant, so >= is the retirement-safe test). Bounded by a monotonic elapsed budget (<= 20000ms), polling every 250ms.
    const perfNow = deps.performanceNow ?? (() => performance.now());
    const pollDbClockAtOrAfter = async (cutoffMs, maxWaitMs) => {
      if (!Number.isSafeInteger(cutoffMs) || cutoffMs < 0) throw fail('db-cutoff-invalid');
      if (!Number.isSafeInteger(maxWaitMs) || maxWaitMs < 0 || maxWaitMs > 20_000) throw fail('db-cutoff-budget-invalid');
      const t0 = perfNow();
      for (;;) {
        if ((await dbNow()) >= cutoffMs) return true;
        if (perfNow() - t0 >= maxWaitMs) return false;
        await sleep(250);
      }
    };
    const pollDbClockPast = async (s, ms, maxMs) => {
      const t0 = await dbNow();
      while ((await dbNow()) - t0 < maxMs) { if ((await dbNow()) - t0 >= ms) return true; await sleep(250); }
      return false;
    };

    // ----- historical-import plants (explicit admin fixture mutations) -----
    const legacyRow = async () => (await ctx.q(`SELECT id, generation_id, account_id, run_id, owner_id FROM storyteller_attempt WHERE state='settled' AND provider_id IS NOT NULL ORDER BY id LIMIT 1`))[0];
    const plantAlteredOriginal = async () => { const r = await legacyRow(); await ctx.q('UPDATE storyteller_attempt SET request_bytes = request_bytes + 1 WHERE id=$1', [r.id]); return r.id; };
    const restoreOriginal = async (id) => { await ctx.q('UPDATE storyteller_attempt SET request_bytes = request_bytes - 1 WHERE id=$1', [id]); };
    const plantConflictingClaim = async () => {
      const r = await legacyRow(); const other = randomUUID();
      const ext = (await ctx.q('SELECT provider_id FROM storyteller_attempt WHERE id=$1', [r.id]))[0].provider_id;
      await ctx.q(`INSERT INTO storyteller_attempt (id, generation_id, account_id, run_id, owner_id, purpose, storyteller_profile_id, storyteller_profile_revision, task_input_version, prompt_version, recipe_version, resource_policy_version,
        requested_model, requested_provider, price_version, attribution, state, reserved_microusd, reserved_input_tokens, reserved_generated_tokens, reserved_reasoning_tokens, estimated_microusd, estimated_input_tokens,
        estimation_method, charged_microusd, reconciliation, request_bytes, policy, settled_at)
        VALUES ($1,$2,$3,$4,$5,'writer-mission.v1','writer-mission.v1',1,1,'writer-mission.v1','writer-mission.v1','writer-mission.v1','m','p','fixture.v1','{}'::jsonb,'unsent',0,0,0,0,0,0,'fixture',0,'unavailable',1,'{}'::jsonb,now())`, [other, r.generation_id, r.account_id, r.run_id, r.owner_id]);
      await ctx.q(`INSERT INTO inference_generation_claim (issuer_namespace, external_generation_id, legacy_attempt_id, attempt_id, observed_at, provenance, correlation_hash) VALUES ($1,$2,$3,NULL,clock_timestamp(),'{}'::jsonb,$4)`, [HISTORICAL_FACT.issuer, Buffer.from(ext, 'utf8'), other, sha('conflict')]);
      return other;
    };
    const removePlantedClaim = async (other) => { await ctx.q('DELETE FROM inference_generation_claim WHERE legacy_attempt_id=$1', [other]); await ctx.q('DELETE FROM storyteller_attempt WHERE id=$1', [other]); };
    const settleCollidingCandidate = async (addition) => {
      const s = await newScenario({}); await open(s); const a = await reserve(s, 1); await dispatch(s, a);
      const before = Number((await ctx.q('SELECT settled_microusd::text x FROM storyteller_funding WHERE id=$1', [s.accountId]))[0].x);
      const r = await settle(s, a, { externalId: addition.externalGenerationId });
      const after = Number((await ctx.q('SELECT settled_microusd::text x FROM storyteller_funding WHERE id=$1', [s.accountId]))[0].x);
      const claims = Number((await ctx.q('SELECT count(*)::int c FROM inference_generation_claim WHERE legacy_attempt_id=$1', [addition.legacyAttemptId]))[0].c);
      // Exact ABI: a structured ok result whose value.outcome is 'uncertain' with the claim-conflict code; durable uncertain attempt; retained liability.
      const state = (await ctx.q(`SELECT state FROM inference_attempt WHERE id=$1`, [a.attemptId]))[0].state;
      const liab = (await ctx.q(`SELECT count(*)::int c FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd' AND (pending_quantity > 0 OR unallocated_quantity > 0)`, [s.operationId]))[0].c;
      return { claimPreserved: claims === 1, uncertain: r.kind === 'ok' && r.value?.outcome === 'uncertain' && r.value?.code === 'receipt-conflict' && state === 'uncertain', retainedLiability: liab > 0, newDebitMicrousd: after - before };
    };

    // ----- legacy cutover negatives on a temporarily disabled lane (journal-worthy fixture mutation) -----
    // Cutover fault plants run only on an independently owned, never-activated fixture whose lane is pristine (disabled, stopped,
    // no activation receipt). The pristine lane row and the restored legacy rows must come back exactly: nothing is erased.
    const laneRow = async () => (await ctx.q(`SELECT to_jsonb(l) r FROM inference_paid_lane l WHERE id='primary'`))[0].r;
    const withPristineLane = async (fn) => {
      const before = await laneRow();
      if (before.mode !== 'disabled' || before.stopped !== true || before.activation_receipt !== null) throw fail('fixture-not-pristine');
      const rowsBefore = JSON.stringify(await snapshotLegacy(ctx.q));
      let result;
      try { result = await fn(); } finally {
        if (JSON.stringify(await laneRow()) !== JSON.stringify(before)) throw fail('pristine-lane-changed');
        if (JSON.stringify(await snapshotLegacy(ctx.q)) !== rowsBefore) throw fail('legacy-rows-not-restored');
      }
      return result;
    };
    // Lane transition for the retained-receipt mode: owned fixture admin path (single admin session) under the SHARED legacy lock, exact
    // expected state and revision, strictly monotonic revision. The receipt is never read-modified, cleared or rewritten.
    const transitionLane = async (expected, next) => {
      await ctx.q('BEGIN');
      try {
        await ctx.q('SELECT pg_advisory_xact_lock($1::bigint)', [LEGACY_ADVISORY_LOCK_KEY]);
        const cur = (await ctx.q(`SELECT mode, stopped, revision::int AS revision FROM inference_paid_lane WHERE id='primary' FOR UPDATE`))[0];
        if (cur.mode !== expected.mode || Number(cur.revision) !== expected.revision) throw fail('lane-transition-state-mismatch');
        const up = await ctx.q(`UPDATE inference_paid_lane SET mode=$1, stopped=$2, revision=$3 WHERE id='primary' AND revision=$4 RETURNING revision::int AS revision`, [next.mode, next.stopped, expected.revision + 1, expected.revision]);
        if (up.length !== 1 || Number(up[0].revision) !== expected.revision + 1) throw fail('lane-transition-refused');
        await ctx.q('COMMIT');
        return expected.revision + 1;
      } catch (e) { await ctx.q('ROLLBACK').catch(() => {}); throw e; }
    };
    const legacyExclusionPass = (pass) => {
      if (pass === 'new-exclusive') return deps.legacyExclusionEntries ? deps.legacyExclusionEntries(ctx, pass) : legacyExclusionEntries(ctx, ensureActive, deps)();
      if (pass !== 'disabled-retained-receipt') throw fail('legacy-exclusion-pass-invalid');
      // Never re-activates: the lane must already carry the retained historical receipt.
      const requireRetained = async () => { const l = await lane(); if (l.mode === 'new-exclusive' || !l.a) throw fail('retained-receipt-lane-invalid'); };
      return (async function* retained() {
        await ensureActive();
        const entries = deps.legacyExclusionEntries ? deps.legacyExclusionEntries(ctx, pass) : legacyExclusionEntries(ctx, requireRetained, deps)();
        const prev = await lane();
        if (!prev.a) throw fail('activation-receipt-missing');
        const receipt = JSON.stringify(prev.a);
        let rev = await transitionLane({ mode: prev.mode, revision: Number(prev.revision) }, { mode: 'disabled', stopped: true });
        try {
          const cur = await lane();
          if (cur.mode !== 'disabled' || JSON.stringify(cur.a) !== receipt || Number(cur.revision) !== rev) throw fail('retained-receipt-lane-invalid');
          yield* entries;
        } finally {
          // forward-only restoration: a NEW higher revision, never a rewound one
          rev = await transitionLane({ mode: 'disabled', revision: rev }, { mode: prev.mode, stopped: prev.stopped });
          const back = await lane();
          if (JSON.stringify(back.a) !== receipt || back.mode !== prev.mode || Number(back.revision) <= Number(prev.revision)) throw fail('activation-receipt-not-restored');
        }
      }());
    };
    const planOutcome = async (verifier) => {
      const { planLegacyCutover } = legacyCutover();
      const r = await ctx.adminDatabase.transaction(ADMIN_POLICY, (tx) => planLegacyCutover(tx, verifier));
      return { refused: r.kind !== 'ok', code: r.code ?? null, lane: await lane() };
    };
    const cutoverWithUnresolvedLegacy = () => withPristineLane(async () => {
      const r = await legacyRow(); const id = randomUUID();
      await ctx.q(`INSERT INTO storyteller_attempt (id, generation_id, account_id, run_id, owner_id, purpose, storyteller_profile_id, storyteller_profile_revision, task_input_version, prompt_version, recipe_version, resource_policy_version,
        requested_model, requested_provider, price_version, attribution, state, reserved_microusd, reserved_input_tokens, reserved_generated_tokens, reserved_reasoning_tokens, estimated_microusd, estimated_input_tokens,
        estimation_method, reconciliation, request_bytes, policy, dispatched_at)
        VALUES ($1,$2,$3,$4,$5,'writer-mission.v1','writer-mission.v1',1,1,'writer-mission.v1','writer-mission.v1','writer-mission.v1','m','p','fixture.v1','{}'::jsonb,'uncertain',0,0,0,0,0,0,'fixture','unknown',1,'{}'::jsonb,now())`, [id, r.generation_id, r.account_id, r.run_id, r.owner_id]);
      try { const o = await planOutcome(verifyLegacyFact); return { ...o, refused: o.refused && o.code === 'unresolved-liability' }; }
      finally { await ctx.q('DELETE FROM storyteller_attempt WHERE id=$1', [id]); }
    });
    const cutoverWithUnknownProvenance = () => withPristineLane(async () => {
      const { createLegacyFactVerifier } = legacyFacts();
      const o = await planOutcome(createLegacyFactVerifier([]));
      return { refused: o.refused && o.code === 'invalid-history', treatedAsNoUsage: !o.refused };
    });
    const cutoverWithMarkerOnlyOrContradictory = () => withPristineLane(async () => {
      const r = await legacyRow();
      await ctx.q(`UPDATE storyteller_attempt SET policy = policy || '{"compatMarker":"writer-mission-custody.v1"}'::jsonb WHERE id=$1`, [r.id]);
      try { const o = await planOutcome(verifyLegacyFact); return { ...o, refused: o.refused && o.code === 'invalid-history' }; }
      finally { await ctx.q(`UPDATE storyteller_attempt SET policy = policy - 'compatMarker' WHERE id=$1`, [r.id]); }
    });
    const retainedClaimCensus = async () => Number((await ctx.q(`SELECT count(*)::int c FROM inference_generation_claim c JOIN storyteller_attempt a ON a.id=c.legacy_attempt_id WHERE a.charged_microusd=400`))[0].c);

    // ----- crash / cancel / stop -----
    const runToPointAndReplace = async (s, point) => {
      await open(s);
      const stages = { 'after-open': 0, 'reserved-child': 1, 'dispatch-before-post': 2, 'dispatch-after-post': 3, 'response-before-settle': 3, 'settlement-before-close': 4 };
      const stage = stages[point]; if (stage === undefined) throw fail('unknown-crash-point');
      let a = null; let observed = null;
      if (stage >= 1) a = await reserve(s, 1);
      if (stage >= 2) await dispatch(s, a);
      if (stage >= 3) await post(s, a);
      // The real normalizer observes the fake response; it is NOT settled (retained exposure, nothing durable changes).
      if (point === 'response-before-settle') observed = await observation(s, a, {});
      if (stage >= 4) await settle(s, a, {});
      const before = deps.fetchCounter.count();
      const fresh = await getRuntime(ctx.database('runtime')); // replacement worker: new custody instance, no in-memory permit
      let handleMinted = false; let settledAndClosed = null; let refusal = null; let terminal = null; let again = null;
      try { again = await reserve(s, 1, { custody: fresh }); } catch (e) {
        if (!e?.custody) throw e; // unexpected exceptions fail the case; only a custody refusal is an expected outcome
        refusal = e.custody.code;
      }
      if (again?.terminal) terminal = { kind: again.terminal.kind, outcome: again.terminal.outcome ?? null }; // exact stored terminal result
      else if (again) {
        handleMinted = Boolean(again.handle);
        // Only the legitimate FIRST invocation (no previous attempt) may mint a send handle; its send path must succeed.
        if (handleMinted) {
          await dispatch(s, again, { custody: fresh }); await post(s, again);
          if (stage === 0) {
            const settled = await settle(s, again, {}); await declareSyntheticTerminal(s);
            const closed = await closeOperation(s, { reason: 'terminal' });
            settledAndClosed = settled.kind === 'ok' && closed.kind === 'ok';
          }
        }
      }
      const count = async (t) => Number((await ctx.q(`SELECT count(*)::int c FROM ${t} WHERE ${t === 'inference_operation' ? 'id' : 'operation_id'}=$1`, [s.operationId]))[0].c);
      return { replacementSends: deps.fetchCounter.count() - before, handleMinted, settledAndClosed, refusal, terminal, firstInvocation: stage === 0, observedKind: observed?.kind ?? null, operations: await count('inference_operation'), attempts: await count('inference_attempt') };
    };
    const cancelDuringTransport = async ({ known }) => {
      const s = await newScenario({}); await open(s); const a = await reserve(s, 1); await dispatch(s, a); await post(s, a);
      const ac = new AbortController(); ac.abort();
      if (known) { const r = await settle(s, a, { charge: 12000 }); return { settled: r.kind === 'ok' && (await ctx.q('SELECT state FROM inference_attempt WHERE id=$1', [a.attemptId]))[0].state === 'settled' }; }
      const r = await settle(s, a, { partial: true });
      const st = (await ctx.q('SELECT state FROM inference_attempt WHERE id=$1', [a.attemptId]))[0].state;
      const pend = Number((await ctx.q(`SELECT COALESCE(sum(pending_quantity),0)::text p FROM inference_operation_window WHERE operation_id=$1 AND metric='microusd'`, [s.operationId]))[0].p);
      return { success: st === 'settled' && r.kind === 'ok' && r.value?.held !== true, unresolvedRetained: st !== 'settled' && pend > 0 };
    };
    const stopAndDrain = async () => {
      await ctx.q(`UPDATE inference_paid_lane SET stopped=true, revision=revision+1 WHERE id='primary'`);
    };
    const asRole = async (role, text) => {
      const pool = ctx.pool(role === RUNTIME_ROLE ? 'runtime' : 'operator');
      try {
        const client = await pool.connect();
        try { await client.query(text); } finally { client.release(); }
      } finally { await pool.end().catch(() => {}); }
    };
    // In-owned-database target mismatch (no connection to any other database): (1) runtime authority over the OPERATOR role's
    // database handle; (2) runtime role handle with a configured valid but wrong database OID. Both inspect the same absent
    // valid UUID and must be refused as not-authorized by the production catalog checker before any business read.
    const wrongRoleOrDatabase = async () => {
      const present = await ctx.q('SELECT count(*)::int AS c FROM inference_operation WHERE id = $1', [ABSENT_OPERATION_ID]);
      if (present[0]?.c !== 0) throw fail('absent-operation-present');
      const base = await authorityFor('runtime');
      const realOid = Number(ctx.owned.databaseOid);
      const wrongOid = realOid === 1 ? 2 : 1;
      const wrongRoleHandle = ctx.database('operator'); closers.push(() => wrongRoleHandle.close?.());
      const wrongOidHandle = ctx.database('runtime'); closers.push(() => wrongOidHandle.close?.());
      const crossRole = await createUsageCustody(wrongRoleHandle, base).inspectOperation(ABSENT_OPERATION_ID);
      const wrongDatabaseOid = await createUsageCustody(wrongOidHandle, { ...base, target: { ...base.target, databaseOid: wrongOid } }).inspectOperation(ABSENT_OPERATION_ID);
      for (const r of [crossRole, wrongDatabaseOid]) if (r?.kind !== 'refused' || r?.code !== 'not-authorized') throw Object.assign(fail('wrong-role-or-database-not-refused'), { custody: { kind: r?.kind ?? 'unknown', code: r?.code ?? null } });
      return Object.freeze({ crossRole, wrongDatabaseOid });
    };
    const reconcile = async (s, { attemptId }) => (await getOperator()).reconcileClaimedAttempt(s.operationId, attemptId);
    // Real recovery -> createStoredClaimLookup -> fixture transport -> real normalizeGenerationLookup -> reconcileClaimedAttempt.
    // response: {status,text} | (request)=>{status,text} | undefined (default: bounded 200 generation body for the claimed id).
    const reconcileViaLookup = async (s, { attemptId, response, externalId, charge = 12000, input = 78000, output = 500 }) => {
      const claimed = externalId ?? (await ctx.q(`SELECT convert_from(external_generation_id,'UTF8') AS e FROM inference_generation_claim WHERE attempt_id=$1`, [attemptId]))[0]?.e;
      if (typeof claimed !== 'string' || claimed === '') throw fail('claim-not-found');
      const requests = [];
      lookupResponder = async (request) => {
        requests.push(request.url);
        if (typeof response === 'function') return response(request);
        return response ?? { status: 200, text: synthesizeLookupBody({ id: claimed, input, output, charge }) };
      };
      try {
        const result = await (await getOperator()).reconcileClaimedAttempt(s.operationId, attemptId);
        return { result, requests, externalId: claimed };
      } finally { lookupResponder = null; }
    };

    const api = {
      newScenario, open, reserve, dispatch, post, settle, closeOperation, buildCloseRequest, raceState, freshCustody, declareSyntheticTerminal, dispose, reserveRequest, withLostCommit, mutateAuthorityUnderLock, raceCloseDispatch,
      releaseLane, publishCap, publishHistoryProjectionCap, storedPlanOf, resolvePlanWithPlatformSnapshot, publishIncompatibleRevision, pollDbClockPast, pollDbClockAtOrAfter, scopeState, submitScope, submitScopeUnproved, dbNow, planLegacy, authorityVerifier: async (role) => (await authorityFor(role)).verifyLegacyFact, get verifyLegacyFact() { return verifyLegacyFact; },
      plantAlteredOriginal, restoreOriginal, plantConflictingClaim, removePlantedClaim, settleCollidingCandidate,
      cutoverWithUnresolvedLegacy, cutoverWithUnknownProvenance, cutoverWithMarkerOnlyOrContradictory, retainedClaimCensus,
      runToPointAndReplace, cancelDuringTransport, stopAndDrain, asRole, wrongRoleOrDatabase, reconcile, reconcileViaLookup,
      lookupRequests: () => lookupLog.map((x) => x.url), native: nativeDeps !== null,
      fetchCount: () => deps.fetchCounter.count(),
      legacyExclusionEntries: (pass = 'new-exclusive') => legacyExclusionPass(pass),
      crossFixedBoundaryWithDbClock: async (s) => { await pollDbClockPast(s, 6000, 20_000); },
      canary,
      sourceCanaryProof: () => sourceProof.map((p) => ({ ...p })),
      attemptCounts: async (operationId) => {
        const r = (await ctx.q(`SELECT count(*)::int AS attempts, count(*) FILTER (WHERE state = 'settled')::int AS settled FROM inference_attempt WHERE operation_id = $1`, [operationId]))[0];
        return { attempts: r.attempts, settled: r.settled };
      },
      operationNative: async (operationId) => {
        const r = (await ctx.q(`SELECT namespace_id::text AS namespace_id, convert_from(namespace_name,'UTF8') AS namespace_name, convert_from(workflow_id,'UTF8') AS workflow_id, convert_from(run_native_id,'UTF8') AS run_native_id, convert_from(workflow_type,'UTF8') AS workflow_type, convert_from(task_queue,'UTF8') AS task_queue FROM inference_operation WHERE id = $1`, [operationId]))[0];
        return r ? { namespaceId: r.namespace_id, namespaceName: r.namespace_name, workflowId: r.workflow_id, runNativeId: r.run_native_id, workflowType: r.workflow_type, taskQueue: r.task_queue } : null;
      },
      ports: async () => ({ runtime: await getRuntime(), operator: await getOperator() }),
      synthetic, fetchCounter: deps.fetchCounter,
    };
    const descriptors = Object.getOwnPropertyDescriptors(api);
    for (const [k, d] of Object.entries(descriptors)) {
      if (k === 'dispose' || typeof d.value !== 'function') continue;
      const f = d.value;
      const isAsync = f.constructor?.name === 'AsyncFunction';
      d.value = (...args) => {
        if (disposed) { const e = fail('harness-disposed'); if (isAsync) return Promise.reject(e); throw e; }
        try { ctx.checkpoint?.(); } catch (e) { if (isAsync) return Promise.reject(e); throw e; }
        return f(...args);
      };
    }
    return Object.freeze(Object.defineProperties({}, descriptors));
  }
  return harness;
}

// ---- IF-E1-17 T04 legacy financial fence: real entrypoints, frozen 20-row mapping (LEGACY-CONSTRUCTION 2-3) ----
const FENCE_REFUSAL = 'Legacy financial mutation is not permitted under the current inference paid lane.';
const importFixed = (rel) => import(new URL(rel, import.meta.url).href);
const messageChain = (e) => { const out = []; for (let c = e, i = 0; c && i < 5; c = c.cause, i += 1) out.push(String(c.message ?? '')); return out; };
const isFenceRefusal = (e) => messageChain(e).some((m) => m === FENCE_REFUSAL);
const FENCE_LOCK_KEY_TEXT = String(LEGACY_ADVISORY_LOCK_KEY);
const SETUP_STATEMENT = /^\s*(begin\b|select\s+set_config\('(statement_timeout|lock_timeout|idle_in_transaction_session_timeout)')/i;
const TERMINAL_STATEMENT = /^\s*(commit|rollback)\b/i;

async function legacyMoney(ctx) {
  return ctx.q(`SELECT 'f' k, id::text, reserved_microusd::text r, settled_microusd::text s FROM storyteller_funding UNION ALL SELECT 'r', id::text, reserved_microusd::text, settled_microusd::text FROM storyteller_run ORDER BY 1, 2`);
}
async function legacyAuthorityRows(ctx) {
  return ctx.q(`SELECT 'p' k, to_jsonb(x)::text j FROM storyteller_current_platform_policy x UNION ALL SELECT 'g', to_jsonb(y)::text FROM storyteller_current_owner_grant y ORDER BY 1, 2`);
}

/**
 * Statement observation for ONE entry: instruments pg.Client.prototype.query between start() and stop().
 * Records {seq,pid,text,boundKey?}; only the advisory lock key 714092631 is ever captured from bound values.
 */
export function createStatementRecorder(pg) {
  const proto = pg?.Client?.prototype;
  if (typeof proto?.query !== 'function') throw fail('adapter-missing');
  let original = null;
  let seq = 0;
  let records = [];
  const stop = () => { if (original) { proto.query = original; original = null; } };
  return Object.freeze({
    start() {
      if (original) throw fail('recorder-active');
      seq = 0; records = [];
      original = proto.query;
      const orig = original;
      proto.query = function recordedQuery(...args) {
        const first = args[0];
        const text = typeof first === 'string' ? first : typeof first?.text === 'string' ? first.text : null;
        if (text !== null) {
          const values = typeof first === 'string' ? args[1] : first?.values;
          const rec = { seq: (seq += 1), pid: this?.processID ?? null, text };
          if (Array.isArray(values) && values.some((v) => String(v) === FENCE_LOCK_KEY_TEXT)) rec.boundKey = LEGACY_ADVISORY_LOCK_KEY;
          records.push(rec);
        }
        return orig.apply(this, args);
      };
    },
    stop,
    active: () => original !== null,
    records: () => records.map((r) => ({ ...r })),
    /** Statements of the session that issued the first BEGIN, excluding BEGIN/timeout setup and COMMIT/ROLLBACK. */
    actorStatements() {
      const begin = records.find((r) => /^\s*begin\b/i.test(r.text));
      if (!begin) return [];
      return records.filter((r) => r.pid === begin.pid && !SETUP_STATEMENT.test(r.text) && !TERMINAL_STATEMENT.test(r.text)).map((r) => ({ ...r }));
    },
  });
}

/**
 * Wraps the callback passed to database.transaction / database.db.transaction (real original delegated to,
 * production transaction ownership preserved). A fence refusal thrown inside the callback is intercepted while the
 * transaction is still open, onRefusal runs, then the refusal is rethrown so normal rollback happens.
 */
export function wrapDatabaseForRefusalProbe(database, { isRefusal, onRefusal }) {
  const wrapRun = (cb) => async (tx) => {
    try { return await cb(tx); } catch (e) {
      if (isRefusal(e)) await onRefusal(e);
      throw e;
    }
  };
  const wrapMethod = (owner) => function wrappedTransaction(...args) {
    const i = args.length - 1;
    if (typeof args[i] !== 'function') throw fail('transaction-callback-missing');
    args[i] = wrapRun(args[i]);
    return owner.transaction.apply(owner, args);
  };
  const origDb = database.db;
  const dbProxy = Object.create(origDb);
  Object.defineProperty(dbProxy, 'transaction', { value: wrapMethod(origDb), enumerable: true });
  const wrapped = Object.create(database);
  Object.defineProperty(wrapped, 'transaction', { value: wrapMethod(database), enumerable: true });
  Object.defineProperty(wrapped, 'db', { value: dbProxy, enumerable: true });
  return wrapped;
}

const dbPgModule = () => createRequire(new URL('../../../../../packages/foundation/db/package.json', import.meta.url))('pg');

// Observer session probes, run from a second pooled admin session while the actor's refusing transaction is still open.
async function runProbes(ctx, category) {
  const { sql } = await import('drizzle-orm');
  return ctx.adminDatabase.transaction({ ...ADMIN_POLICY, lockTimeoutMs: 1_000 }, async (tx) => {
    const got = (await tx.execute(sql`SELECT pg_try_advisory_xact_lock(${LEGACY_ADVISORY_LOCK_KEY}::bigint) AS got`)).rows[0].got;
    const rowLocks = {};
    if (category === 'A') {
      for (const [name, stmt] of [
        ['storyteller_funding', sql`SELECT id FROM storyteller_funding FOR UPDATE NOWAIT`],
        ['storyteller_run', sql`SELECT id FROM storyteller_run FOR UPDATE NOWAIT`],
        ['storyteller_attempt', sql`SELECT id FROM storyteller_attempt FOR UPDATE NOWAIT`],
      ]) {
        const rows = (await tx.execute(stmt)).rows;
        if (rows.length === 0) throw fail('probe-fixture-rows-missing');
        rowLocks[name] = rows.length;
      }
    }
    return { advisoryTryLock: got, rowLocksFree: category === 'A' ? rowLocks : null };
  });
}

function summarize(stmts) {
  return stmts.map((s) => ({ seq: s.seq, text: s.text.replace(/\s+/g, ' ').slice(0, 70), ...(s.boundKey ? { boundKey: s.boundKey } : {}) }));
}

async function runLegacyEntry(ctx, ensureActive, rec, spec) {
  await ensureActive();
  const moneyBefore = await legacyMoney(ctx);
  const authBefore = await legacyAuthorityRows(ctx);
  let probe = null;
  const probeNow = async () => { probe ??= await runProbes(ctx, spec.category); };
  const wrapped = wrapDatabaseForRefusalProbe(ctx.adminDatabase, { isRefusal: isFenceRefusal, onRefusal: probeNow });
  let thrown = null; let result = null;
  rec.start();
  try { result = await spec.invoke(wrapped, probeNow); } catch (e) { thrown = e; } finally { rec.stop(); }
  const structured = spec.structured === true;
  const refusalOk = structured
    ? JSON.stringify(result) === JSON.stringify({ ok: false, outcome: 'refused', refusals: [{ id: 'legacy-financial-fence', message: FENCE_REFUSAL }] })
    : thrown !== null && isFenceRefusal(thrown);
  if (!refusalOk) throw Object.assign(fail('wrong-refusal'), { entry: spec.id, detail: thrown ? String(thrown.message).slice(0, 120) : 'no-throw' });
  const stmts = rec.actorStatements();
  if (probe === null) throw Object.assign(fail('probe-missing'), { entry: spec.id });
  let probesOk;
  if (spec.category === 'A') {
    const first = stmts[0]; const second = stmts[1];
    const orderOk = Boolean(first) && /pg_advisory_xact_lock\(\s*\$1::bigint\s*\)/.test(first.text) && first.boundKey === LEGACY_ADVISORY_LOCK_KEY
      && Boolean(second) && /inference_paid_lane/.test(second.text) && stmts.length === 2;
    if (!orderOk) throw Object.assign(fail('statement-order'), { entry: spec.id, observed: summarize(stmts) });
    probesOk = probe.advisoryTryLock === false && probe.rowLocksFree !== null;
  } else {
    if (stmts.length !== 0) throw Object.assign(fail('sql-before-refusal'), { entry: spec.id, observed: summarize(stmts) });
    probesOk = probe.advisoryTryLock === true;
  }
  if (!probesOk) throw Object.assign(fail('probe-failed'), { entry: spec.id, probe });
  if (JSON.stringify(await legacyMoney(ctx)) !== JSON.stringify(moneyBefore)) throw Object.assign(fail('legacy-write-leaked'), { entry: spec.id });
  if (spec.authorityUnchanged && JSON.stringify(await legacyAuthorityRows(ctx)) !== JSON.stringify(authBefore)) throw Object.assign(fail('legacy-authority-changed'), { entry: spec.id });
  return { id: spec.id, row: spec.row, category: spec.category, statements: summarize(stmts), refusalOk, probesOk, probe };
}

// Pure helper: capturedPolicy/execution.policy exactly as obs00-b-dispatch-authority (call ~281-289), no DB.
async function buildLegacyAuthorityInputs({ ownerId, accountId, runId }) {
  const { storytellerCatalogue } = await importFixed('../../../../../packages/domain/storyteller/dist/src/profiles/index.js');
  const { prepareStorytellerTask } = await importFixed('../../../../../packages/domain/storyteller/dist/src/tasks/index.js');
  const { resolveIndependentAuthorityFromStore } = await importFixed('../../../../../packages/story-engine/dist/storyteller/current-authority.js');
  const digest = 'ef'.repeat(32); const route = 'fake:economy'; const priceVersion = 'obs00-dispatch.v1';
  const profile = (revision, id) => ({
    schemaVersion: 1, id, revision, enabled: true, allowedRoutes: [route], defaultRoute: route, fundingModes: ['prepaid'], recovery: 'explicit-resume',
    limits: { maxInputTokensPerRequest: 1_000, maxSerializedBytesPerRequest: 4_096, maxGeneratedTokensPerRequest: 128, maxReasoningTokensPerRequest: 0, maxInputTokensPerOperation: 3_000, maxGeneratedTokensPerOperation: 256, maxModelRoundsPerOperation: 2, maxReadsPerOperation: 0, maxRetainedReadBytes: 0, maxMicrousdPerOperation: '0', maxInFlightDispatches: 2, maxBackgroundJobsPerWindow: 0 },
    windows: [],
  });
  const platform = { revision: 1, profile: profile(1, 'obs00-dispatch-platform.v1'), routeMap: { schemaVersion: 1, revision: 1, routes: [{ route, provider: 'Fake', model: 'fake/test', priceVersion, fundingModes: ['prepaid'], executionPolicyDigest: digest, sourceDigest: digest }] }, enabled: true };
  const grant = { id: randomUUID(), revision: 1, userId: ownerId, accountId, runId, entitlementProfile: profile(1, 'obs00-dispatch-entitlement.v1'), restrictions: [], enabled: true, revokedAt: null, noExpiry: true, expiresAt: null, requestedRoute: route, requestedFundingMode: 'prepaid', operatorId: 'op-obs00', approvalIdentity: 'approval-obs00' };
  const store = resolveIndependentAuthorityFromStore({ platform, grant });
  if (store.kind !== 'allowed') throw fail('authority-fixture-invalid');
  const executionPolicy = { version: 'obs00-dispatch.v1', route, model: 'fake/test', provider: 'Fake', priceVersion, inputMicrousdPerMillion: '0', outputMicrousdPerMillion: '0', maxInputTokens: 1_000, maxOutputTokens: 128, timeoutMs: 5_000 };
  prepareStorytellerTask({
    task: 'opening', source: { draftId: randomUUID(), draftRevision: 1 }, profile: storytellerCatalogue.resolve({ id: 'absurd-action-comedy', revision: 1 }),
    execution: { mode: 'provider', accountId, runId, dispatchReview: { mode: 'hold' }, policy: executionPolicy },
    resources: { version: 'storyteller-resources.v2', recipe: { version: 'single-turn.v1', maxModelRounds: 1, maxReads: 0, tools: 'disabled', automaticEscalation: false }, envelope: { maxSerializedRequestBytes: 48_000, maxInputTokens: 1_000, maxGeneratedTokens: 128, maxReasoningTokens: 0, maxMicrousd: '1000000000000', deadlineMs: 5_000 }, authority: { kind: 'effective-usage-policy', policy: store.policy } },
    context: { premise: { title: 'Trial', premise: 'A disposable dispatch trial.', storytellingDirection: 'Direct.' }, current: null, selected: null, items: [], notes: [], evidence: [] },
  });
  return { capturedPolicy: store.policy, executionPolicy };
}

/** The frozen 20-row mapping (TASKS T04). Compiled owners are imported lazily; nothing runs at import. */
function legacyEntrySpecs(ctx, fx) {
  const se = (m) => importFixed(`../../../../../packages/story-engine/dist/${m}.js`);
  const ch = (m) => importFixed(`../../../../../tools/chamber/dist/src/${m}.js`);
  const ids = () => ({ accountId: randomUUID(), runId: randomUUID(), ownerId: randomUUID(), generationId: randomUUID() });
  const isoNow = () => new Date().toISOString();
  const rawTx = (fn) => (db) => db.transaction(ADMIN_POLICY, (tx) => fn(tx));
  const A = (row, id, invoke, extra = {}) => ({ row, id, category: 'A', invoke, ...extra });
  const B = (row, id, fn) => ({ row, id, category: 'B', invoke: rawTx(fn) });
  const providerTask = async (f) => {
    const { createRequestAuditFixtureCases } = await importFixed('../../../../../packages/domain/storyteller/dist/src/providers/request-audit-fixtures.js');
    const { executionPolicySchema } = await importFixed('../../../../../packages/domain/storyteller/dist/src/tasks/index.js');
    const base = createRequestAuditFixtureCases({ caseIds: ['opening-narrative'] })[0].task;
    const task = { ...base, execution: { ...base.execution, accountId: f.accountId, runId: f.runId } };
    executionPolicySchema.parse(task.execution);
    return task;
  };
  const chamberConfig = (f, recipe) => ({ accountId: f.accountId, runId: f.runId, recipe });
  const credits = () => ({ availableMicrousd: 250_000n, verifiedAt: isoNow(), validUntil: new Date(Date.now() + 3_600_000).toISOString() });
  return [
    A(1, 'budget.reserve (lockAllowance)', async (db) => { const f = ids(); const { createStorytellerBudget } = await se('storyteller/budget'); return createStorytellerBudget(db).reserve({ id: randomUUID(), generationId: f.generationId, ownerId: f.ownerId, task: await providerTask(f) }); }),
    A(1, 'budget.dispatch (lockAllowance)', async (db) => { const f = ids(); const { createStorytellerBudget } = await se('storyteller/budget'); const task = await providerTask(f); return createStorytellerBudget(db).dispatch(randomUUID(), task.execution, true); }),
    A(2, 'budget.stop', async (db) => { const { createStorytellerBudget } = await se('storyteller/budget'); return createStorytellerBudget(db).stop(randomUUID()); }),
    A(3, 'writer-mission-custody.planWriterProviderStepInTransaction', rawTx(async (tx) => (await se('storyteller/writer-mission-custody')).planWriterProviderStepInTransaction(tx, {}))),
    A(4, 'writer-mission-custody.finalizeDurableWriterDeliveryInTransaction', rawTx(async (tx) => (await se('storyteller/writer-mission-custody')).finalizeDurableWriterDeliveryInTransaction(tx, {}))),
    A(5, 'writer-mission-custody.finalizeDurableWriterSentFailureInTransaction', rawTx(async (tx) => (await se('storyteller/writer-mission-custody')).finalizeDurableWriterSentFailureInTransaction(tx, {}))),
    A(6, 'launch-admission.admitLaunchWriterMission', async (db) => (await se('storyteller/launch-admission')).admitLaunchWriterMission(db, { ownerId: randomUUID(), operationId: randomUUID(), libraryRootHash: 'a'.repeat(64), libraryRootRevision: 1 })),
    A(7, 'test-revoke-current-owner-grant.revokeCurrentOwnerGrantUnderFundingLock', rawTx(async (tx) => (await se('storyteller/test-revoke-current-owner-grant')).revokeCurrentOwnerGrantUnderFundingLock(tx, { accountId: randomUUID(), runId: randomUUID() }, randomUUID()))),
    A(8, 'test-synthetic-current-authority.insertSyntheticCurrentAuthorityForTest', async (db) => {
      const f = ids(); const inputs = await buildLegacyAuthorityInputs(f);
      return (await se('storyteller/test-synthetic-current-authority')).insertSyntheticCurrentAuthorityForTest(db, { ...inputs, ownerId: f.ownerId, accountId: f.accountId, runId: f.runId });
    }, { authorityUnchanged: true }),
    A(9, 'execution.createStorytellerExecution.claimGeneration', async (db) => (await se('storyteller/execution')).createStorytellerExecution(db, {}).claimGeneration({ generationId: randomUUID(), pinnedRoot: null })),
    B(10, 'execution.insertScriptedCustodyAttempt', async (tx) => (await se('storyteller/execution')).insertScriptedCustodyAttempt(tx, {})),
    B(11, 'execution.saveCustodyResultOnAttempt', async (tx) => (await se('storyteller/execution')).saveCustodyResultOnAttempt(tx, {})),
    A(12, 'action-executions.advance', async (db) => (await se('campaign/action-executions')).createCampaignActionExecutions(db).advance(randomUUID())),
    A(13, 'action-execution-controls.control', async (db) => (await se('campaign/action-execution-controls')).createActionExecutionControls(db)({ ownerId: randomUUID(), storyId: randomUUID(), operationId: randomUUID(), body: { executionId: randomUUID(), expectedRevision: 0, action: 'pause' } })),
    B(14, 'action-executions.settleActionExecution', async (tx) => (await se('campaign/action-executions')).settleActionExecution(tx, {})),
    B(15, 'narrative-intent-settlement.settleNarrativeIntentExecution', async (tx) => (await se('campaign/narrative-intent-settlement')).settleNarrativeIntentExecution(tx, {})),
    B(16, 'writer-continuation.scheduleWriterContinuation', async (tx) => (await se('storyteller/writer-continuation')).scheduleWriterContinuation(tx, {})),
    A(17, 'chamber.bootstrapLocalStoryFunding', async (db) => (await ch('story-funding')).bootstrapLocalStoryFunding(db, { accountId: fx.accountId, defaultRunId: randomUUID(), accountLimitMicrousd: 250_000n, defaultRunLimitMicrousd: 100_000n, defaultRunMaxAttempts: 1, trial: null, verifiedAt: isoNow() }), { reserveAccount: true }),
    A('18a', 'chamber.provisionAndPreflightLiveEvaluation', async (db) => { const f = ids(); return (await ch('live-evaluation-run')).provisionAndPreflightLiveEvaluation({ database: db, config: chamberConfig(f, { maxMicrousd: '250000', primaryCalls: 1 }), manifest: {}, review: {}, credits: credits() }); }),
    A('18b', 'chamber.enableSingleLiveAttempt', async (db) => { const f = ids(); return (await ch('live-evaluation-run')).enableSingleLiveAttempt(db, { accountId: f.accountId, runId: f.runId }); }),
    A('18c', 'chamber.closeSingleLiveAttempt', async (db) => { const f = ids(); return (await ch('live-evaluation-run')).closeSingleLiveAttempt(db, { accountId: f.accountId, runId: f.runId }); }),
    A('18d', 'chamber.provisionMemoryEvaluation', async (db) => { const f = ids(); return (await ch('memory-evaluation-run')).provisionMemoryEvaluation({ database: db, config: chamberConfig(f, { maxMicrousd: '250000', modelRounds: 1 }), manifest: {}, review: {}, credits: credits() }); }),
    A(19, 'testlab-grant-store.ensureTestlabGrant', async (db, probeNow) => {
      const { ensureTestlabGrant, buildTestlabSuiteApprovalIdentity } = await importFixed('../../../../../scripts/repo-tools/testlab-grant-store.mjs');
      const { sql } = await import('drizzle-orm');
      const adapter = (tx) => ({ async query(text, params = []) {
        const parts = text.split(/(\$\d+)/); const chunks = parts.map((p) => (/^\$\d+$/.test(p) ? sql`${params[Number(p.slice(1)) - 1]}` : sql.raw(p)));
        return tx.execute(sql.join(chunks, sql.raw('')));
      } });
      const now = Number((await ctx.q(`SELECT (extract(epoch from clock_timestamp())*1000)::bigint AS ms`))[0].ms);
      const suiteId = 'suite-turn03-smoke';
      const deps = { withTransaction: (fn) => db.transaction(ADMIN_POLICY, async (tx) => { const r = await fn(adapter(tx)); if (r?.refusals?.some((x) => x.id === 'legacy-financial-fence')) await probeNow(); return r; }) };
      return ensureTestlabGrant(deps, { ownerId: randomUUID(), suiteId, targetIdentity: 'disposable', operatorId: 'operator-testlab', approvalIdentity: buildTestlabSuiteApprovalIdentity(suiteId), now });
    }, { structured: true }),
  ];
}

/** Harness entry list: each runs one real entrypoint under the recorder; row 20 is covered by rows 1/4 (no invocation). */
export function legacyExclusionEntries(ctx, ensureActive, deps = {}) {
  const pg = deps.pg ?? dbPgModule();
  return async function* runAll() {
    const rec = createStatementRecorder(pg);
    try {
      await ensureActive();
      const accountId = randomUUID(); const runId = randomUUID();
      await ctx.q('INSERT INTO storyteller_funding (id, limit_microusd, stopped, verified_at, reserved_microusd) VALUES ($1,250000,false,now(),5000)', [accountId]);
      await ctx.q('INSERT INTO storyteller_run (id, account_id, limit_microusd, max_attempts, enabled) VALUES ($1,$2,100000,3,true)', [runId, accountId]);
      for (const spec of legacyEntrySpecs(ctx, { accountId, runId })) {
        const fetchBefore = deps.fetchCounter?.count?.() ?? 0; // captured BEFORE the entry is invoked
        const receipt = await runLegacyEntry(ctx, ensureActive, rec, spec);
        receipt.fetchBefore = fetchBefore; receipt.fetchAfter = deps.fetchCounter?.count?.() ?? 0;
        if (spec.reserveAccount) {
          const after = Number((await ctx.q('SELECT reserved_microusd::text r FROM storyteller_funding WHERE id=$1', [accountId]))[0].r);
          if (after !== 5000) throw Object.assign(fail('reserve-zeroed'), { entry: spec.id });
          receipt.reserveStill5000 = true;
        }
        yield receipt;
      }
      yield { id: 'row-20-applySavedRepair', row: 20, category: 'covered', statements: [], refusalOk: true, probesOk: true, coveredBy: [1, 4] };
    } finally { rec.stop(); }
  };
}

/** Composition: returns closures; no dependency invoked here. */
export function composeSqlFixture(deps) {
  if (typeof deps?.admit !== 'function' || typeof deps?.cases?.length !== 'number' || typeof deps?.acquire !== 'function') throw fail('adapter-missing');
  let fixture = null;
  let released = false;
  return Object.freeze({
    async runCase(id) {
      const c = deps.cases.find((x) => x.id === id);
      if (!c) throw fail('unknown-case');
      if (released) throw fail('fixture-closed');
      const admission = await deps.admit();
      fixture ??= await deps.acquire(admission);
      return c.run(fixture);
    },
    async close() {
      if (!fixture || released) return { ok: true, acquired: false };
      released = true;
      return { ok: await fixture.release(), acquired: true };
    },
  });
}
