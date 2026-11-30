/**
 * Pure strict model of the optional durable `agentWorker` ownership record
 * stored on an attached v2 registry environment (WR-E1-05 EXECUTION section 1).
 * No I/O and no registry import: the registry owner imports this module and
 * performs the compare-and-write under the caller-held slot lock.
 */

export const AGENT_WORKER_RECORD_VERSION = 1;
export const AGENT_WORKER_PHASES = Object.freeze([
  'prepare-pending',
  'create-pending',
  'parked',
  'activation-pending',
  'active',
  'park-incomplete',
]);

const RECORD_KEYS = [
  'binding',
  'createAttemptId',
  'deploymentUid',
  'desiredReplicas',
  'manifestSha256',
  'memoryProfile',
  'namespaceUid',
  'phase',
  'temporalNamespaceId',
  'version',
];
const BINDING_KEYS = ['bundleSha256', 'digest', 'fingerprint', 'nodes', 'ref'];
const NODE_KEYS = ['configId', 'manifestDigest', 'targetDigest'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SHA256_ID = /^sha256:[0-9a-f]{64}$/;
const NODE_NAME = /^[a-z0-9][a-z0-9.-]{0,252}$/;

export class AgentWorkerError extends Error {
  /**
   * @param {string} id
   * @param {string} message
   */
  constructor(id, message) {
    super(message);
    this.name = 'AgentWorkerError';
    this.id = id;
  }
}

/**
 * @param {string} id
 * @param {string} message
 * @returns {never}
 */
function fail(id, message) {
  throw new AgentWorkerError(id, message);
}

/** @param {unknown} v */
function isPlainObject(v) {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

/**
 * @param {unknown} value
 * @param {string[]} keys sorted
 * @param {string} label
 */
function assertExactKeys(value, keys, label) {
  if (!isPlainObject(value)) fail('agent-worker-invalid', `${label} must be an object.`);
  const actual = Object.keys(/** @type {object} */ (value)).sort();
  if (actual.length !== keys.length || actual.some((k, i) => k !== keys[i])) {
    fail('agent-worker-invalid', `${label} must contain exactly: ${keys.join(', ')}.`);
  }
}

/** @param {unknown} v */
export function isCanonicalUuid(v) {
  return typeof v === 'string' && UUID.test(v);
}

/**
 * Strict 04 receipt binding: exact five fields; every admitted node carries a
 * complete identity whose targetDigest equals the host digest (a matching
 * configId alone is never enough).
 *
 * @param {unknown} binding
 * @param {{ admittedNodes?: readonly string[] }} [options]
 */
export function validateAgentWorkerReceiptBinding(binding, options = {}) {
  assertExactKeys(binding, BINDING_KEYS, 'agentWorker.binding');
  const b = /** @type {Record<string, any>} */ (binding);
  if (typeof b.fingerprint !== 'string' || !SHA256_HEX.test(b.fingerprint)) {
    fail('agent-worker-invalid', 'binding.fingerprint must be 64 lowercase hex.');
  }
  if (b.ref !== `offscreen-dev-workspace:agent-${b.fingerprint}`) {
    fail('agent-worker-invalid', 'binding.ref must be the exact agent ref of the fingerprint.');
  }
  if (typeof b.digest !== 'string' || !SHA256_ID.test(b.digest)) {
    fail('agent-worker-invalid', 'binding.digest must be sha256:<64 hex>.');
  }
  if (typeof b.bundleSha256 !== 'string' || !SHA256_HEX.test(b.bundleSha256)) {
    fail('agent-worker-invalid', 'binding.bundleSha256 must be 64 lowercase hex.');
  }
  if (!isPlainObject(b.nodes)) fail('agent-worker-invalid', 'binding.nodes must be an object.');
  const names = Object.keys(b.nodes).sort();
  if (names.length === 0) fail('agent-worker-invalid', 'binding.nodes must not be empty.');
  if (options.admittedNodes) {
    const expected = [...options.admittedNodes].sort();
    if (expected.length !== names.length || expected.some((n, i) => n !== names[i])) {
      fail('agent-worker-invalid', 'binding.nodes do not match the exact admitted dev nodes.');
    }
  }
  for (const name of names) {
    if (!NODE_NAME.test(name)) fail('agent-worker-invalid', `binding node name invalid: ${name}`);
    const node = b.nodes[name];
    assertExactKeys(node, NODE_KEYS, `binding.nodes.${name}`);
    for (const key of NODE_KEYS) {
      if (typeof node[key] !== 'string' || !SHA256_ID.test(node[key])) {
        fail('agent-worker-invalid', `binding.nodes.${name}.${key} must be sha256:<64 hex>.`);
      }
    }
    if (node.targetDigest !== b.digest) {
      fail('agent-worker-invalid', `binding.nodes.${name}.targetDigest differs from the receipt digest.`);
    }
  }
  return deepFreeze(structuredClone(b));
}

/** @param {any} value */
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Strict record validation. Returns the (same) record on success.
 *
 * @param {unknown} record
 * @param {{ admittedNodes?: readonly string[] }} [options]
 */
export function validateAgentWorkerRecord(record, options = {}) {
  assertExactKeys(record, RECORD_KEYS, 'agentWorker');
  const r = /** @type {Record<string, any>} */ (record);
  if (r.version !== AGENT_WORKER_RECORD_VERSION) {
    fail('agent-worker-invalid', 'agentWorker.version must be 1.');
  }
  if (!AGENT_WORKER_PHASES.includes(r.phase)) {
    fail('agent-worker-invalid', `agentWorker.phase is not recognized: ${String(r.phase)}`);
  }
  if (!isCanonicalUuid(r.namespaceUid)) fail('agent-worker-invalid', 'namespaceUid must be a canonical UUID.');
  if (!isCanonicalUuid(r.temporalNamespaceId)) fail('agent-worker-invalid', 'temporalNamespaceId must be a canonical UUID.');
  if (r.deploymentUid !== null && !isCanonicalUuid(r.deploymentUid)) {
    fail('agent-worker-invalid', 'deploymentUid must be null or a canonical UUID.');
  }
  if (typeof r.createAttemptId !== 'string' || !UUID_V4.test(r.createAttemptId)) {
    fail('agent-worker-invalid', 'createAttemptId must be a UUIDv4.');
  }
  if (r.memoryProfile !== 'lean' && r.memoryProfile !== 'fallback') {
    fail('agent-worker-invalid', 'memoryProfile must be lean or fallback.');
  }
  if (r.desiredReplicas !== 0 && r.desiredReplicas !== 1 && r.desiredReplicas !== 2) {
    fail('agent-worker-invalid', 'desiredReplicas must be 0, 1 or 2.');
  }
  if (r.manifestSha256 !== null && (typeof r.manifestSha256 !== 'string' || !SHA256_HEX.test(r.manifestSha256))) {
    fail('agent-worker-invalid', 'manifestSha256 must be null or 64 lowercase hex.');
  }
  if (r.binding !== null) validateAgentWorkerReceiptBinding(r.binding, options);

  const uid = r.deploymentUid;
  const phase = r.phase;
  switch (phase) {
    case 'prepare-pending':
      if (r.desiredReplicas === 0) fail('agent-worker-invalid', 'prepare-pending requires desiredReplicas 1 or 2.');
      if (uid === null && (r.binding !== null || r.manifestSha256 !== null)) {
        fail('agent-worker-invalid', 'first prepare-pending carries no binding or manifest.');
      }
      if (uid !== null && r.binding === null) {
        fail('agent-worker-invalid', 'prepare-pending for a known deployment retains its binding.');
      }
      break;
    case 'create-pending':
      if (r.desiredReplicas === 0) fail('agent-worker-invalid', 'create-pending requires desiredReplicas 1 or 2.');
      if (uid !== null) fail('agent-worker-invalid', 'create-pending cannot carry a deployment UID.');
      if (r.binding === null) fail('agent-worker-invalid', 'create-pending requires the full binding.');
      if (r.manifestSha256 !== null) fail('agent-worker-invalid', 'create-pending has no active manifest yet.');
      break;
    case 'parked':
      if (r.desiredReplicas !== 0) fail('agent-worker-invalid', 'parked requires desiredReplicas 0.');
      if (uid === null || r.binding === null) fail('agent-worker-invalid', 'parked requires deployment UID and binding.');
      break;
    case 'activation-pending':
    case 'active':
      if (r.desiredReplicas === 0) fail('agent-worker-invalid', `${phase} requires desiredReplicas 1 or 2.`);
      if (uid === null || r.binding === null) fail('agent-worker-invalid', `${phase} requires deployment UID and binding.`);
      if (r.manifestSha256 === null) fail('agent-worker-invalid', `${phase} requires manifestSha256.`);
      break;
    case 'park-incomplete':
      if (uid === null && r.binding === null) {
        fail('agent-worker-invalid', 'park-incomplete without a UID must retain the unresolved create binding.');
      }
      break;
    default:
      break;
  }
  return record;
}

/** @param {any} r */
function isUnresolvedPending(r) {
  return (
    r.phase === 'create-pending' ||
    (r.phase === 'park-incomplete' && r.deploymentUid === null)
  );
}

/**
 * Pure transition check. `current`/`next` are a record or null (absent).
 * Throws AgentWorkerError('agent-worker-transition' | 'agent-worker-pending').
 *
 * `options.noUnknownMutation` must be true (proven by the caller under the same
 * lock) to return from prepare-pending to the prior parked/absent state.
 *
 * @param {object | null} current
 * @param {object | null} next
 * @param {{ noUnknownMutation?: boolean }} [options]
 */
export function assertAgentWorkerTransition(current, next, options = {}) {
  /** @type {any} */
  const c = current;
  /** @type {any} */
  const n = next;
  const refuse = (/** @type {string} */ why) => fail('agent-worker-transition', why);
  const pending = (/** @type {string} */ why) => fail('agent-worker-pending', why);

  if (c !== null) validateAgentWorkerRecord(c);
  if (n !== null) validateAgentWorkerRecord(n);

  if (c === null) {
    if (n === null) return;
    if (n.phase !== 'prepare-pending' || n.deploymentUid !== null) {
      refuse('first admission must persist prepare-pending with no UID.');
    }
    return;
  }

  // Unknown or ambiguous custody is never cleared, replaced or advanced here.
  if (isUnresolvedPending(c)) {
    if (n === null) pending('unresolved create custody cannot be cleared.');
    if (c.phase === 'park-incomplete' || n.phase === 'create-pending') {
      if (JSON.stringify(c) !== JSON.stringify(n)) {
        pending('unresolved create custody requires a separate operator recovery decision.');
      }
      return;
    }
  }

  if (n === null) {
    if (c.phase === 'prepare-pending' && c.deploymentUid === null && options.noUnknownMutation === true) return;
    refuse('absent state is reachable only from a first prepare-pending proven free of unknown mutation.');
  }

  // Immutable identity.
  for (const key of ['namespaceUid', 'temporalNamespaceId', 'createAttemptId']) {
    if (c[key] !== n[key]) refuse(`${key} is immutable.`);
  }
  if (c.deploymentUid !== null && c.deploymentUid !== n.deploymentUid) {
    refuse('deploymentUid is immutable once acknowledged.');
  }
  if (c.binding !== null && JSON.stringify(c.binding) !== JSON.stringify(n.binding)) {
    refuse('a recorded binding is frozen; changed artifacts need the separate compatibility route.');
  }
  const same = (/** @type {string} */ k) => JSON.stringify(c[k]) === JSON.stringify(n[k]);

  if (c.phase === n.phase && JSON.stringify(c) === JSON.stringify(n)) return;

  switch (`${c.phase}>${n.phase}`) {
    case 'parked>prepare-pending':
      if (!same('manifestSha256')) refuse('prepare-pending retains the parked manifest hash.');
      return;
    case 'prepare-pending>create-pending':
      if (c.deploymentUid !== null) refuse('a known deployment is never created again.');
      if (c.binding !== null) refuse('first create requires the binding to be newly recorded.');
      if (c.desiredReplicas !== n.desiredReplicas || c.memoryProfile !== n.memoryProfile) {
        refuse('create-pending retains the prepared intent.');
      }
      return;
    case 'prepare-pending>activation-pending':
      if (c.deploymentUid === null) refuse('activation requires an acknowledged deployment UID.');
      if (c.desiredReplicas !== n.desiredReplicas || c.memoryProfile !== n.memoryProfile) {
        refuse('activation retains the prepared replica count and memory profile.');
      }
      return;
    case 'prepare-pending>parked':
      if (options.noUnknownMutation !== true || c.deploymentUid === null) {
        refuse('returning to parked requires a known deployment and proof of no unknown mutation.');
      }
      if (!same('manifestSha256')) refuse('parked retains the prior manifest hash.');
      return;
    case 'prepare-pending>park-incomplete':
      if (c.deploymentUid === null) refuse('park-incomplete from an unprepared create is not representable.');
      if (c.desiredReplicas !== n.desiredReplicas || c.memoryProfile !== n.memoryProfile) {
        refuse('park-incomplete retains the last desired count and memory profile.');
      }
      return;
    case 'create-pending>activation-pending':
      if (n.deploymentUid === null) refuse('acknowledgment requires the exact created UID.');
      if (!same('desiredReplicas') || !same('memoryProfile')) refuse('acknowledgment retains the intended count and profile.');
      return;
    case 'create-pending>parked':
      if (n.deploymentUid === null) refuse('acknowledgment requires the exact created UID.');
      if (!same('manifestSha256')) refuse('parked retains the prior manifest hash.');
      return;
    case 'create-pending>park-incomplete':
      if (n.deploymentUid !== null && n.deploymentUid !== c.deploymentUid && c.deploymentUid !== null) refuse('UID is immutable.');
      if (!same('desiredReplicas') || !same('memoryProfile')) refuse('park-incomplete retains the last desired count and memory profile.');
      return;
    case 'activation-pending>active':
      if (!same('desiredReplicas') || !same('memoryProfile') || !same('manifestSha256')) refuse('active retains the activation intent.');
      return;
    case 'activation-pending>park-incomplete':
    case 'active>park-incomplete':
      if (!same('desiredReplicas') || !same('memoryProfile') || !same('manifestSha256')) refuse('park-incomplete retains last desired count, memory profile and manifest.');
      return;
    case 'park-incomplete>parked':
      if (n.deploymentUid === null) refuse('parked requires a known UID.');
      return;
    case 'park-incomplete>activation-pending':
    case 'park-incomplete>active':
      refuse('an incomplete park cannot be re-activated without parking.');
      return;
    default:
      refuse(`transition ${c.phase} -> ${n.phase} is not permitted.`);
  }
}

/**
 * @param {any} record
 * @returns {boolean}
 */
export function agentWorkerHoldsUnresolvedCustody(record) {
  return record !== null && record !== undefined && (isUnresolvedPending(record) || record.phase === 'prepare-pending' || record.phase === 'park-incomplete');
}
