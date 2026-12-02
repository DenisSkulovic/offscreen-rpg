import { execFileSync } from 'node:child_process';
import {
  closeSync,
  constants as fsConstants,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { isAbsolute, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Joint operator runner for the E1 native qualification consumers (DE-E1-02).
 * Importing this module has no side effect and loads neither consumer, host nor admission owner; they are loaded
 * lazily by `main` after every environment and custody check has passed.
 */

export const REQUIRED_ADDRESS = '127.0.0.1:7233';
export const SUITE_CEILING_MS = 190_000;
/** One shared backend retrieval deadline (queryRequiredTraces) plus a hard process-level ceiling above it. */
export const QUERY_DEADLINE_MS = 30_000;
export const QUERY_CEILING_MS = 35_000;
export const CEILING_CLEANUP_MS = 30_000;
export const MAX_RECORDS = 4096;
export const MAX_LINE_BYTES = 4096;
const FINAL_EVENT = 'final';

// ---------------------------------------------------------------------------------------------------------------
// Incremental custody journal (IR-H01)
// ---------------------------------------------------------------------------------------------------------------

const RESERVED = new Set(['sequence', 'timestamp', 'sourceSha', 'attemptId', 'event']);
const TEXT = /^[A-Za-z0-9._:@/ -]{0,200}$/;
const FIELD_TYPES = Object.freeze({
  consumer: 'text', namespace: 'text', namespaceId: 'text', queue: 'text', generation: 'int', operationId: 'int',
  workflowId: 'text', runId: 'text', originalRunId: 'text', existingRunId: 'text', kind: 'text', target: 'text',
  outcome: 'text', reason: 'text', residualName: 'text', retentionDays: 'int', ok: 'bool', profileId: 'text',
  clusterName: 'text', contextName: 'text', port: 'int', baselineUid: 'text', targetUnchanged: 'bool',
  nativeStatus: 'text', telemetryStatus: 'text', journalStatus: 'text', unresolved: 'ints',
});
export const CUSTODY_EVENTS = Object.freeze([
  'namespace-intent', 'namespace-admitted', 'namespace-refused', 'worker-start-intent', 'worker-start-result',
  'workflow-start-intent', 'workflow-start-result', 'cleanup-intent', 'cleanup-result', FINAL_EVENT,
]);
const INTENT_OF = Object.freeze({
  'namespace-admitted': 'namespace-intent',
  'namespace-refused': 'namespace-intent',
  'worker-start-result': 'worker-start-intent',
  'workflow-start-result': 'workflow-start-intent',
  'cleanup-result': 'cleanup-intent',
});
const INTENTS = new Set(Object.values(INTENT_OF));
/** Result outcomes that leave custody unresolved: failed/uncertain cleanup or start, unexpected acknowledged runs. */
const ADVERSE_OUTCOMES = new Set(['failed', 'uncertain', 'unexpected-acknowledged']);
const MUTATION_INTENTS = new Set(['worker-start-intent', 'workflow-start-intent']);
const isAdverse = (row) => INTENT_OF[row.event] && row.event !== 'namespace-admitted' && ADVERSE_OUTCOMES.has(row.outcome);

function journalError(code) {
  return new Error(`custody-journal: ${code}`);
}

function checkFields(row) {
  if (!CUSTODY_EVENTS.includes(row?.event)) throw journalError('unknown-event');
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === 'event' || value === undefined) continue;
    if (RESERVED.has(key)) throw journalError('reserved-field');
    const type = FIELD_TYPES[key];
    if (!type) throw journalError('unknown-field');
    const good =
      (type === 'text' && typeof value === 'string' && TEXT.test(value)) ||
      (type === 'int' && Number.isSafeInteger(value) && value >= 0) ||
      (type === 'bool' && typeof value === 'boolean') ||
      (type === 'ints' && Array.isArray(value) && value.length <= 64 && value.every((n) => Number.isSafeInteger(n) && n > 0));
    if (!good) throw journalError('invalid-field');
    out[key] = value;
  }
  return out;
}

/**
 * Operator-owned custody path: absolute, parent is a private operator-owned directory (no symlink), file absent.
 * Returns nothing; throws a bounded refusal.
 */
export function validateCustodyPath(path, { lstat = lstatSync, uid = process.getuid?.() } = {}) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || !path.endsWith('.jsonl')) {
    throw journalError('path-invalid');
  }
  const parent = dirname(path);
  let dir;
  try {
    dir = lstat(parent);
  } catch {
    throw journalError('parent-missing');
  }
  if (dir.isSymbolicLink() || !dir.isDirectory()) throw journalError('parent-not-directory');
  if (uid !== undefined && dir.uid !== uid) throw journalError('parent-not-owned');
  if ((dir.mode & 0o077) !== 0) throw journalError('parent-not-private');
  let existing = null;
  try {
    existing = lstat(path);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw journalError('path-unverifiable');
  }
  if (existing) throw journalError('file-exists');
}

/**
 * Exclusive (`wx`, 0600, no symlink follow), never truncated or reused. Each append is one complete synchronous
 * write of a newline-delimited JSON record followed by fsync. Returns the record sequence.
 */
export function openCustodyJournal({ path, sourceSha, attemptId, now = () => new Date().toISOString(), io = {} }) {
  const open = io.open ?? openSync;
  const write = io.write ?? writeSync;
  const sync = io.sync ?? fsyncSync;
  const close = io.close ?? closeSync;
  validateCustodyPath(path, io.path ?? {});
  let fd;
  try {
    fd = open(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
  } catch {
    throw journalError('create-failed');
  }
  let sequence = 0;
  let failed = false;
  const open_ = new Map();
  const adverse_ = [];

  function append(row) {
    if (failed) throw journalError('append-after-failure');
    if (sequence >= MAX_RECORDS) {
      failed = true;
      throw journalError('record-cap');
    }
    let fields;
    try {
      fields = checkFields(row);
      const operation = fields.operationId;
      const intentName = INTENT_OF[row.event];
      if (intentName) {
        const intent = open_.get(operation);
        if (!intent || intent !== intentName) throw journalError('unbound-result');
      } else if (operation !== undefined && row.event !== FINAL_EVENT) {
        throw journalError('unexpected-operation');
      }
      const next = sequence + 1;
      const record = { sequence: next, timestamp: now(), event: row.event, sourceSha, attemptId, ...fields };
      const line = `${JSON.stringify(record)}\n`;
      const bytes = Buffer.from(line, 'utf8');
      if (bytes.length > MAX_LINE_BYTES) throw journalError('line-cap');
      let offset = 0;
      while (offset < bytes.length) offset += write(fd, bytes, offset, bytes.length - offset);
      sync(fd);
      sequence = next;
      if (INTENTS.has(row.event)) open_.set(next, row.event);
      if (intentName) open_.delete(operation);
      if (isAdverse(record)) adverse_.push(next);
      return next;
    } catch (error) {
      failed = true;
      throw error?.message?.startsWith('custody-journal:') ? error : journalError('append-failed');
    }
  }

  return {
    append,
    sequence: () => sequence,
    failed: () => failed,
    unresolved: () => [...open_.keys(), ...adverse_].sort((a, b) => a - b),
    close() {
      failed = true;
      try {
        close(fd);
      } catch {
        // retained file stays as written
      }
    },
  };
}

/**
 * Read-only inspection of a retained journal. A truncated or invalid tail, a sequence gap, mixed identity or a
 * missing final record is `incomplete`, never a pass. Nothing is modified.
 */
export function inspectCustodyJournal(path, { read = readFileSync } = {}) {
  let text;
  try {
    text = read(path, 'utf8');
  } catch {
    return { status: 'incomplete', reason: 'unreadable', records: 0, unresolved: [] };
  }
  const result = { status: 'incomplete', reason: '', records: 0, unresolved: [], final: null };
  const lines = text.split('\n');
  const terminated = text.endsWith('\n');
  if (terminated) lines.pop();
  const open = new Map();
  const adverseRows = [];
  let identity = null;
  for (let index = 0; index < lines.length; index += 1) {
    let row;
    try {
      row = JSON.parse(lines[index]);
    } catch {
      result.reason = index === lines.length - 1 ? 'truncated-tail' : 'invalid-line';
      break;
    }
    if (row?.sequence !== index + 1 || !CUSTODY_EVENTS.includes(row.event)) {
      result.reason = 'sequence-gap';
      break;
    }
    const mark = `${row.sourceSha}/${row.attemptId}`;
    identity ??= mark;
    if (identity !== mark) {
      result.reason = 'identity-mismatch';
      break;
    }
    result.records += 1;
    if (INTENTS.has(row.event)) open.set(row.sequence, row.event);
    const bound = INTENT_OF[row.event];
    if (bound && open.get(row.operationId) === bound) open.delete(row.operationId);
    if (isAdverse(row)) adverseRows.push(row.sequence);
    if (row.event === FINAL_EVENT) result.final = row;
  }
  result.unresolved = [...open.keys(), ...adverseRows].sort((a, b) => a - b);
  if (!result.reason) {
    if (!terminated && lines.length > 0) result.reason = 'truncated-tail';
    else if (result.records === 0) result.reason = 'empty';
    else if (!result.final || lines.length !== result.records || JSON.parse(lines.at(-1)).event !== FINAL_EVENT) {
      result.reason = 'missing-final';
    }
  }
  if (!result.reason) result.status = 'complete';
  return result;
}

/** PASS only for a structurally complete journal whose final row passed and leaves nothing unresolved. */
export function custodyVerdict(inspection) {
  return (
    inspection.status === 'complete' &&
    inspection.unresolved.length === 0 &&
    (inspection.final?.unresolved ?? []).length === 0 &&
    inspection.final?.nativeStatus === 'passed' &&
    inspection.final?.journalStatus === 'complete'
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------------------------

const HEX40 = /^[0-9a-f]{40}$/;
const TARGET_KEYS = ['ok', 'profileId', 'clusterName', 'contextName', 'port', 'baselineUid'];

function repoRoot() {
  return fileURLToPath(new URL('../../../../', import.meta.url));
}

function defaultGit(args) {
  return execFileSync('git', args, { cwd: repoRoot(), encoding: 'utf8', timeout: 10_000 });
}

async function loadDefaults() {
  const owner = await import('../../../platform/temporal/namespaces.mjs');
  const commands = await import('../../../platform/common/commands.mjs');
  const probe = await import('../../../../packages/foundation/temporal-runtime/verification/qualification.mjs');
  const agent = await import('../../../../packages/ai/agent-core/verification/qualification.mjs');
  return {
    createNamespace: owner.createQualificationNamespace,
    assertAdmission: owner.assertQualificationNamespaceAdmission,
    NamespaceError: owner.QualificationNamespaceError,
    assertPlatformTarget: commands.assertPlatformTarget,
    validateEnv: agent.validateQualificationEnv,
    runProbe: probe.runProbeQualification,
    runProbeExporterNegative: probe.runProbeExporterNegative,
    runAgent: agent.runAgentQualification,
  };
}

function refuse(out, reason) {
  out(JSON.stringify({ status: 'refused', reason }));
  return 1;
}

function targetTuple(value) {
  const tuple = {};
  for (const key of TARGET_KEYS) tuple[key] = value?.[key];
  return tuple;
}

function sameTarget(a, b) {
  return TARGET_KEYS.every((key) => Object.is(a?.[key], b?.[key]));
}

/** Test-only exporter that always rejects; no network is reachable through it. */
const rejectingFetch = async () => {
  throw new Error('exporter-unavailable');
};

function ceiling(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Strict operator runner. Validation completes before any command, connection or file creation; the journal and its
 * `namespace-intent` row precede the strict owner call; both consumers receive the SAME in-process admission object.
 */
export async function main(env = process.env, deps = {}) {
  const out = deps.stdout ?? ((line) => console.log(line));
  const argv = deps.argv ?? process.argv.slice(2);
  if (argv.length > 0) return refuse(out, 'arguments-refused');
  if (env.E1_QUALIFY !== '1') return refuse(out, 'opt-in-required');
  if (env.OFFSCREEN_DURABLE_EXECUTION_PROOF !== 'authorized') return refuse(out, 'proof-authorization-required');
  if (env.POC_NAMESPACE !== undefined) return refuse(out, 'namespace-supplied');
  if (env.POC_TEMPORAL_ADDRESS !== REQUIRED_ADDRESS) return refuse(out, 'address-required');
  const sourceSha = env.E1_SOURCE_SHA;
  if (typeof sourceSha !== 'string' || !HEX40.test(sourceSha)) return refuse(out, 'source-sha-invalid');
  if (env.E1_TRACE !== undefined && env.E1_TRACE !== '1') return refuse(out, 'trace-invalid');
  const traceEnabled = env.E1_TRACE === '1';
  const custodyPath = env.E1_CUSTODY_PATH;
  if (typeof custodyPath !== 'string' || custodyPath === '') return refuse(out, 'custody-path-required');

  const attemptId = (deps.randomUUID ?? randomUUID)().replaceAll('-', '');
  const namespace = `offscreen-agent-poc-${attemptId}`;
  const lib = deps.lib ?? (await loadDefaults());
  // Pure validator on the derived env (loopback, name, credential refusal); authorization is separate.
  const checked = lib.validateEnv({ ...env, POC_NAMESPACE: namespace });
  if (!checked.ok) return refuse(out, checked.reason);

  const git = deps.git ?? defaultGit;
  let head;
  let dirty;
  try {
    head = git(['rev-parse', 'HEAD']).trim();
    dirty = git(['status', '--porcelain']).trim() !== '';
  } catch {
    return refuse(out, 'source-unverifiable');
  }
  if (head !== sourceSha) return refuse(out, 'source-sha-mismatch');
  if (dirty) return refuse(out, 'source-dirty');

  let journal;
  try {
    journal = (deps.openJournal ?? openCustodyJournal)({ path: custodyPath, sourceSha, attemptId, now: deps.now, io: deps.io });
  } catch {
    return refuse(out, 'custody-unavailable');
  }

  const summary = {
    status: 'failed',
    attempt: attemptId,
    namespace,
    sourceSha,
    trace: traceEnabled ? 'enabled' : 'disabled',
    suites: {},
    journal: { status: 'open' },
  };
  const state = { native: 'failed', residual: null, backend: null };

  // Telemetry: local receipts, exports, then one backend retrieval of the five positive traces (never the negative).
  const telemetryStatus = () => {
    if (!traceEnabled) return 'disabled';
    const probe = summary.suites.probe?.trace;
    const agent = summary.suites.agent?.trace;
    const negative = summary.suites['exporter-negative']?.trace;
    const required = [...(probe?.cases ?? []), ...(agent?.cases ?? [])];
    const local = probe?.status === 'local-valid' && agent?.status === 'local-valid' && required.length === 5 && required.every((c) => c.status === 'valid');
    const exports = [...(probe?.exports ?? []), ...(agent?.exports ?? [])];
    const exported = exports.length === 5 && exports.every((e) => e.status === 'exported');
    const negativeOk = negative?.status === 'export-failed' && negative.queried === false;
    if (!local || !negativeOk) return 'failed';
    if (!exported) return 'export-failed';
    if (!state.backend) return 'query-not-run';
    return state.backend.status === 'verified' ? 'backend-verified' : 'backend-failed';
  };
  const finish = (code) => {
    let journalStatus = journal.failed() ? 'failed' : 'complete';
    const unresolved = journal.unresolved();
    const nativeStatus = state.native === 'passed' && unresolved.length === 0 && journalStatus === 'complete' ? 'passed' : 'failed';
    if (!journal.failed()) {
      try {
        journal.append({
          event: FINAL_EVENT,
          nativeStatus,
          telemetryStatus: telemetryStatus(),
          journalStatus,
          unresolved: unresolved.slice(0, 64),
        });
      } catch {
        journalStatus = 'failed';
      }
    }
    journal.close();
    summary.journal = { status: journalStatus, records: journal.sequence(), unresolved: unresolved.slice(0, 64) };
    summary.nativeStatus = nativeStatus;
    summary.telemetryStatus = telemetryStatus();
    if (state.backend) summary.backend = state.backend;
    // Native status stays independent; a requested joint trace qualification also needs the backend proof.
    const jointTrace = !traceEnabled || summary.telemetryStatus === 'backend-verified';
    summary.status = nativeStatus === 'passed' && journalStatus === 'complete' && jointTrace ? 'passed' : 'failed';
    if (traceEnabled && !jointTrace && nativeStatus === 'passed') summary.reason ??= 'telemetry-backend-proof-missing';
    for (const suiteReceipt of Object.values(summary.suites)) {
      // Full expected span records stay in memory for the query; the printed summary keeps only bounded identities.
      if (Array.isArray(suiteReceipt?.trace?.cases)) {
        suiteReceipt.trace = { ...suiteReceipt.trace, cases: suiteReceipt.trace.cases.map(({ spans: _spans, ...rest }) => rest) };
      }
    }
    out(JSON.stringify(summary));
    return summary.status === 'passed' ? 0 : code || 1;
  };

  // Strict namespace creation: target first, then the durable intent, only then the owner call.
  let target;
  try {
    target = targetTuple(lib.assertPlatformTarget('dev'));
    if (target.ok !== true || target.profileId !== 'dev') throw new Error('target');
  } catch {
    summary.reason = 'target-unverified';
    return finish(1);
  }
  let intent;
  try {
    intent = journal.append({ event: 'namespace-intent', namespace, retentionDays: 1, ...target });
  } catch {
    summary.reason = 'custody-write-failed';
    return finish(1);
  }

  let admission;
  try {
    admission = lib.createNamespace('dev', namespace, { authorized: true, retentionDays: 1, expectedTarget: target });
  } catch (error) {
    const known = lib.NamespaceError && error instanceof lib.NamespaceError;
    const reason = known ? error.code : 'owner-error';
    // A residual cannot be excluded for an unknown owner failure; never adopt, delete or retry.
    const residualName = known ? error.residualName ?? undefined : namespace;
    summary.reason = reason;
    if (residualName) summary.residualNamespace = residualName;
    try {
      journal.append({ event: 'namespace-refused', operationId: intent, reason, residualName });
    } catch {
      summary.reason = 'custody-write-failed';
    }
    return finish(1);
  }
  if (!sameTarget(target, admission?.target) || admission.name !== namespace) {
    summary.reason = 'admission-identity-mismatch';
    summary.residualNamespace = namespace;
    try {
      journal.append({ event: 'namespace-refused', operationId: intent, reason: 'identity-mismatch', residualName: namespace });
    } catch {
      // reported through the journal status
    }
    return finish(1);
  }
  try {
    journal.append({
      event: 'namespace-admitted',
      operationId: intent,
      namespace,
      namespaceId: admission.id,
      retentionDays: 1,
      targetUnchanged: true,
      ...targetTuple(admission.target),
    });
  } catch {
    summary.reason = 'custody-write-failed';
    return finish(1);
  }

  // After the suite ceiling no new mutation is journaled (so none is performed); late acknowledgments and cleanup
  // of already acknowledged owned resources still are.
  const stop = { mutations: false };
  const recordCustody = (row) => {
    if (stop.mutations && MUTATION_INTENTS.has(row.event)) throw journalError('mutations-stopped');
    return journal.append(row);
  };
  const options = { address: checked.address, recordCustody, attemptId, trace: traceEnabled };
  const consumerDeps = deps.consumerDeps ?? {};
  const ceilingMs = deps.suiteCeilingMs ?? SUITE_CEILING_MS;

  async function recheck() {
    // Same strict owner recheck before each consumer and before the final receipt.
    if (lib.assertAdmission(admission) !== admission) throw new Error('admission-substituted');
  }

  async function suite(name, run) {
    try {
      await recheck();
    } catch {
      summary.suites[name] = { status: 'not-started', reason: 'admission-recheck-failed' };
      return false;
    }
    try {
      const running = run();
      running.catch(() => undefined);
      let receipt;
      try {
        receipt = await ceiling(running, ceilingMs, 'suite-ceiling');
      } catch (error) {
        if (error?.message !== 'suite-ceiling') throw error;
        stop.mutations = true;
        // Bounded grace for the consumer's own cleanup of acknowledged owned resources; its late receipt never passes.
        await ceiling(running, deps.ceilingCleanupMs ?? CEILING_CLEANUP_MS, 'ceiling-cleanup').catch(() => undefined);
        throw error;
      }
      summary.suites[name] = receipt;
      return receipt?.status === 'passed' || receipt?.status === 'pass';
    } catch (error) {
      summary.suites[name] = { status: 'failed', reason: String(error?.message ?? 'failed').slice(0, 120) };
      return false;
    }
  }

  // Exactly the five positive receipts, one shared deadline, GET only; never the exporter-negative case.
  async function backendQuery() {
    const receipts = [...(summary.suites.probe?.trace?.cases ?? []), ...(summary.suites.agent?.trace?.cases ?? [])];
    const exports = [...(summary.suites.probe?.trace?.exports ?? []), ...(summary.suites.agent?.trace?.exports ?? [])];
    if (summary.suites.probe?.trace?.status !== 'local-valid' || summary.suites.agent?.trace?.status !== 'local-valid'
      || exports.length !== 5 || !exports.every((e) => e.status === 'exported')) {
      state.backend = { status: 'not-queried', reasons: ['export-prerequisite'] };
      return;
    }
    try {
      const traces = deps.traces ?? (await import('../../../../packages/foundation/temporal-runtime/verification/traces.mjs'));
      const fetchImpl = deps.queryFetch ?? globalThis.fetch;
      const result = await ceiling(
        traces.queryRequiredTraces(fetchImpl, receipts, { ...(deps.queryDeps ?? {}), totalMs: deps.queryDeadlineMs ?? QUERY_DEADLINE_MS }),
        deps.queryCeilingMs ?? QUERY_CEILING_MS,
        'query-ceiling',
      );
      const reasons = [...result.failures, ...result.results.filter((item) => item.status !== 'verified').map((item) => `${String(item.name).slice(0, 40)}:${String(item.reason).slice(0, 40)}`)].slice(0, 16);
      state.backend = {
        status: result.status === 'verified' ? 'verified' : 'failed',
        reasons,
        calls: result.results.reduce((sum, item) => sum + item.calls, 0),
        cases: result.results.map((item) => ({ name: item.name, status: item.status, calls: item.calls })),
      };
    } catch (error) {
      state.backend = { status: 'failed', reasons: [String(error?.message ?? 'query-error').slice(0, 60)] };
    }
  }

  let ok = await suite('probe', () => lib.runProbe(admission, options, consumerDeps.probe ?? {}));
  if (ok) ok = await suite('agent', () => lib.runAgent(admission, { ...options, sourceSha }, consumerDeps.agent ?? {}));
  if (ok && traceEnabled) await backendQuery();
  if (ok && traceEnabled) {
    ok = await suite('exporter-negative', () =>
      lib.runProbeExporterNegative(admission, options, { ...(consumerDeps.probe ?? {}), fetch: rejectingFetch }),
    );
  }
  if (ok) {
    try {
      await recheck();
    } catch {
      ok = false;
      summary.reason = 'final-admission-recheck-failed';
    }
  }
  if (journal.failed()) ok = false;
  state.native = ok ? 'passed' : 'failed';
  return finish(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.env));
}
