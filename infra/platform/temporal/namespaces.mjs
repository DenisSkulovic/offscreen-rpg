import { readPlatformProfile } from '../common/profile.mjs';
import { assertPlatformTarget, runPlatformCommand } from '../common/commands.mjs';
import { randomUUID } from 'node:crypto';

const NAME = /^[a-z][a-z0-9-]{0,62}$/;

function assertName(name) {
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new Error('invalid Temporal namespace name');
  }
}

function namespaceCommand(profileId, args, run) {
  const profile = readPlatformProfile(profileId);
  return run('kubectl', [
    '--context', profile.contextName, '-n', profile.namespaces.temporal,
    'exec', 'deploy/temporal-admintools', '--',
    'temporal', 'operator', 'namespace', ...args,
    '--address', 'temporal-frontend:7233',
  ], { timeoutMs: 30_000 });
}

/** Parse the JSON response only; a generic Kubernetes "not found" is not absence. */
export function parseTemporalDescribe(text, status, name) {
  if (name !== undefined) assertName(name);
  const body = String(text ?? '');
  if (status !== 0) {
    const missing = name
      ? new RegExp(`namespace\\s+["']?${name}["']?\\s+(?:is\\s+)?(?:not found|does not exist)`, 'i')
      : /namespace\s+[^\n]+\s+(?:is\s+)?(?:not found|does not exist)/i;
    if (/\bNamespaceNotFound\b/.test(body) || missing.test(body)) {
      return { status: 'absent' };
    }
    return { status: 'command-failed', detail: 'Temporal namespace describe failed' };
  }
  try {
    const value = JSON.parse(body);
    const info = value.namespaceInfo ?? value.NamespaceInfo;
    const config = value.config ?? value.Config;
    const id = info?.id ?? info?.Id;
    const actualName = info?.name ?? info?.Name;
    const raw = config?.workflowExecutionRetentionTtl ?? config?.WorkflowExecutionRetentionTtl;
    const retentionSeconds = typeof raw === 'number' ? raw :
      typeof raw === 'string' && /^\d+s$/.test(raw) ? Number(raw.slice(0, -1)) :
      raw === '24h0m0s' ? 86400 : 0;
    if (typeof id !== 'string' || !id ||
        (name !== undefined && actualName !== name) ||
        !Number.isSafeInteger(retentionSeconds) || retentionSeconds <= 0) {
      throw new Error('incomplete namespace response');
    }
    return { status: 'ready', id, retentionSeconds };
  } catch {
    return { status: 'malformed-output', detail: 'Temporal namespace describe returned invalid JSON or identity' };
  }
}

/** Read-only namespace observation through the owned admin deployment. */
export function describeTemporalNamespace(profileId, name, { run = runPlatformCommand } = {}) {
  assertName(name);
  const result = namespaceCommand(profileId, ['describe', '--namespace', name, '--output', 'json'], run);
  if (result.timedOut || result.missing || result.status == null) {
    return { status: 'command-failed', detail: 'Temporal namespace describe transport failed' };
  }
  return parseTemporalDescribe(result.ok ? result.stdout : result.stderr, result.ok ? 0 : result.status, name);
}

const DEV_NAMESPACE_NAME = /^offscreen-dev-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REGISTERED_STATES = new Set([1, 'NAMESPACE_STATE_REGISTERED', 'Registered']);

/** Single explicit value across camel/Pascal aliases; conflicting aliases are ambiguous. */
function aliasValue(object, camel, pascal) {
  const a = object?.[camel];
  const b = object?.[pascal];
  if (a !== undefined && b !== undefined && a !== b) return { conflict: true };
  return { value: a !== undefined ? a : b };
}

/**
 * Strict read-only observation that a dev Temporal namespace is exactly the
 * expected name/ID, retained for 86400s and explicitly Registered. Used by the
 * optional-role owner only. Never creates, retries or repairs; the ordinary
 * ensure/parse path is unchanged. Returns a fixed code, never raw output.
 * @returns {{ ok: true, namespace: string, id: string, retentionSeconds: 86400 } | { ok: false, reason: 'invalid-binding' | 'observation-failed' | 'identity-mismatch' | 'not-registered' }}
 */
export function observeRegisteredDevNamespace(name, expectedId, { run = runPlatformCommand } = {}) {
  if (typeof name !== 'string' || !DEV_NAMESPACE_NAME.test(name) || name.length > 63 ||
      typeof expectedId !== 'string' || !CANONICAL_UUID.test(expectedId)) {
    return { ok: false, reason: 'invalid-binding' };
  }
  let result;
  try {
    result = namespaceCommand('dev', ['describe', '--namespace', name, '--output', 'json'], run);
  } catch {
    return { ok: false, reason: 'observation-failed' };
  }
  if (result?.ok !== true || result.status !== 0 || result.timedOut || result.missing ||
      typeof result.stdout !== 'string') {
    return { ok: false, reason: 'observation-failed' };
  }
  const parsed = parseTemporalDescribe(result.stdout, 0, name);
  if (parsed.status !== 'ready') return { ok: false, reason: 'observation-failed' };
  let value;
  try {
    value = JSON.parse(result.stdout);
  } catch {
    return { ok: false, reason: 'observation-failed' };
  }
  const info = value?.namespaceInfo ?? value?.NamespaceInfo;
  const fields = [
    aliasValue(value, 'namespaceInfo', 'NamespaceInfo'),
    aliasValue(info, 'name', 'Name'),
    aliasValue(info, 'id', 'Id'),
    aliasValue(info, 'state', 'State'),
  ];
  if (fields.some((f) => f.conflict)) return { ok: false, reason: 'observation-failed' };
  const [, actualName, actualId, state] = fields;
  if (actualName.value !== name || actualId.value !== expectedId || parsed.id !== expectedId ||
      parsed.retentionSeconds !== 86400) {
    return { ok: false, reason: 'identity-mismatch' };
  }
  if (!REGISTERED_STATES.has(state.value)) return { ok: false, reason: 'not-registered' };
  return { ok: true, namespace: name, id: expectedId, retentionSeconds: 86400 };
}

/**
 * Register once after the environment owner has verified readiness and absence.
 * Namespace registration is not part of ordinary read-only platform observation.
 */
export function createTemporalNamespace(profileId, name, retentionDays, { run = runPlatformCommand } = {}) {
  assertName(name);
  if (!Number.isSafeInteger(retentionDays) || retentionDays < 1 || retentionDays > 30) {
    throw new Error('invalid Temporal namespace retention');
  }
  const result = namespaceCommand(profileId, [
    'create', '--namespace', name, '--retention', `${retentionDays}d`,
  ], run);
  if (!result.ok) {
    const alreadyExists = new RegExp(`namespace\\s+["']?${name}["']?\\s+already exists`, 'i');
    if (result.timedOut || result.missing ||
        !(/\bNamespaceAlreadyExists\b/.test(result.stderr ?? '') || alreadyExists.test(result.stderr ?? ''))) {
      throw new Error('Temporal namespace create failed');
    }
  }
}

const QUALIFICATION_NAME = /^offscreen-agent-poc-[a-z0-9-]{8,35}$/;
const TARGET_FIELDS = Object.freeze(['ok', 'profileId', 'clusterName', 'contextName', 'port', 'baselineUid']);
const admissions = new WeakSet();

/** Bounded refusal: only a reason code and, if creation is uncertain, the residual name. */
export class QualificationNamespaceError extends Error {
  constructor(code, residualName) {
    super(`Temporal qualification namespace refused: ${code}` +
      (residualName ? ` (potential residual namespace ${residualName})` : ''));
    this.name = 'QualificationNamespaceError';
    this.code = code;
    this.residualName = residualName ?? null;
  }
}

function targetTuple(value) {
  if (value === null || typeof value !== 'object') return null;
  const tuple = {};
  for (const field of TARGET_FIELDS) tuple[field] = value[field];
  return tuple;
}

function sameTarget(a, b) {
  return TARGET_FIELDS.every((field) => Object.is(a[field], b[field]));
}

function checkTarget(expected, run, residualName) {
  let live;
  try {
    live = targetTuple(assertPlatformTarget('dev', { run }));
  } catch {
    throw new QualificationNamespaceError('target-unverified', residualName);
  }
  if (live.ok !== true || !sameTarget(expected, live)) {
    throw new QualificationNamespaceError('target-drift', residualName);
  }
}

function guardedNamespaceCommand(args, run, code, residualName) {
  try {
    return namespaceCommand('dev', args, run);
  } catch {
    throw new QualificationNamespaceError(code, residualName);
  }
}

function isCleanSuccess(result) {
  return result?.ok === true && result.status === 0 && !result.timedOut && !result.missing;
}

/** Exact name-specific absence evidence; every other shape is ambiguous. */
function isExactAbsence(result, name) {
  if (result?.ok !== false || !Number.isInteger(result.status) || result.status === 0 ||
      result.timedOut || result.missing || (result.stdout ?? '') !== '' ||
      typeof result.stderr !== 'string') {
    return false;
  }
  const absence = new RegExp(
    `^(?:Error:\\s*)?Namespace (["']?)${name}\\1 (?:is not found|not found|does not exist)\\.?$`, 'i');
  // Pinned native CLI wraps the name-specific absence; both names must match exactly.
  const wrappedAbsence = `Error: unable to describe namespace ${name}: Namespace ${name} is not found.`;
  const trailer = `command terminated with exit code ${result.status}`;
  let absent = 0;
  let trailers = 0;
  for (const line of result.stderr.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (absence.test(line) || (result.status === 1 && line === wrappedAbsence)) absent += 1;
    else if (line === trailer) trailers += 1;
    else return false;
  }
  return absent === 1 && trailers <= 1;
}

function describeRaw(name, run, code, residualName) {
  return guardedNamespaceCommand(['describe', '--namespace', name, '--output', 'json'], run, code, residualName);
}

/**
 * Strict single-owner creation of a fresh qualification namespace. Never retries,
 * deletes, repairs or adopts; the caller owns name reservation and exclusion.
 */
export function createQualificationNamespace(profileId, name, options = {}) {
  const { authorized, retentionDays, expectedTarget, run = runPlatformCommand } = options ?? {};
  if (authorized !== true) throw new QualificationNamespaceError('not-authorized');
  if (profileId !== 'dev') throw new QualificationNamespaceError('invalid-profile');
  if (typeof name !== 'string' || !QUALIFICATION_NAME.test(name)) {
    throw new QualificationNamespaceError('invalid-name');
  }
  if (retentionDays !== 1) throw new QualificationNamespaceError('invalid-retention');
  const target = targetTuple(expectedTarget);
  if (!target || target.ok !== true || target.profileId !== 'dev') {
    throw new QualificationNamespaceError('invalid-target');
  }

  checkTarget(target, run);
  const before = describeRaw(name, run, 'absence-unverified');
  if (isCleanSuccess(before)) throw new QualificationNamespaceError('namespace-exists');
  if (!isExactAbsence(before, name)) throw new QualificationNamespaceError('absence-ambiguous');
  checkTarget(target, run);

  const created = guardedNamespaceCommand(
    ['create', '--namespace', name, '--retention', '1d'], run, 'create-uncertain', name);
  if (!isCleanSuccess(created)) throw new QualificationNamespaceError('create-uncertain', name);

  checkTarget(target, run, name);
  const after = describeRaw(name, run, 'verify-failed', name);
  const parsed = isCleanSuccess(after) ? parseTemporalDescribe(after.stdout, 0, name) : null;
  if (parsed?.status !== 'ready' || !parsed.id || parsed.retentionSeconds !== 86400) {
    throw new QualificationNamespaceError('verify-failed', name);
  }
  checkTarget(target, run, name);

  const admission = Object.freeze({
    profileId: 'dev',
    name,
    id: parsed.id,
    retentionSeconds: 86400,
    target: Object.freeze({ ...target }),
    attemptId: randomUUID(),
  });
  admissions.add(admission);
  return admission;
}

/** Recheck a process-local admission; returns the identical object or refuses. */
export function assertQualificationNamespaceAdmission(admission, { run = runPlatformCommand } = {}) {
  if (admission === null || typeof admission !== 'object' || !admissions.has(admission)) {
    throw new QualificationNamespaceError('admission-unrecognized');
  }
  checkTarget(admission.target, run);
  const result = describeRaw(admission.name, run, 'verify-failed');
  const parsed = isCleanSuccess(result) ? parseTemporalDescribe(result.stdout, 0, admission.name) : null;
  if (parsed?.status !== 'ready' || parsed.id !== admission.id || parsed.retentionSeconds !== 86400) {
    throw new QualificationNamespaceError('verify-failed');
  }
  return admission;
}
