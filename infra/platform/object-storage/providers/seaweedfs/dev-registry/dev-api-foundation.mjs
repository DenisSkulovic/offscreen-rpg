/**
 * Pure strict model of the optional durable `apiFoundation` ownership record
 * stored on an attached v2 registry environment (API-E1-10 T01).
 * No I/O and no registry import: the registry owner imports this module and
 * performs the compare-and-write under the caller-held slot lock. Journal
 * file bytes are never read here; only the registry-held checkpoint is
 * validated (contract: work/changes/open/api-foundation/JOURNAL-CUSTODY.md).
 *
 * `null` is an absent record or an explicitly null field. `undefined`, a
 * missing key or any other shape is unknown and refused, never defaulted.
 */

export const API_FOUNDATION_RECORD_VERSION = 1;
export const API_FOUNDATION_PHASES = Object.freeze([
  'prepare-pending',
  'create-pending',
  'parked',
  'activation-pending',
  'active',
  'park-incomplete',
]);
export const API_FOUNDATION_MAX_JOURNAL_RECORDS = 2048;
export const API_FOUNDATION_MAX_JOURNAL_BYTES = 8388608;

const RECORD_KEYS = [
  'binding',
  'createAttemptId',
  'deploymentUid',
  'desiredReplicas',
  'journal',
  'manifestSha256',
  'namespaceUid',
  'phase',
  'temporalNamespaceId',
  'version',
  'workerBinding',
];
const BINDING_KEYS = ['digest', 'fingerprint', 'nodes', 'ref'];
const NODE_KEYS = ['configId', 'manifestDigest', 'targetDigest'];
const WORKER_BINDING_KEYS = [
  'bundleSha256',
  'deploymentUid',
  'digest',
  'ref',
  'temporalNamespaceId',
];
const JOURNAL_KEYS = ['bytes', 'device', 'inode', 'records', 'sha256'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SHA256_ID = /^sha256:[0-9a-f]{64}$/;
const NODE_NAME = /^[a-z0-9][a-z0-9.-]{0,252}$/;
// Same strict semantics as infra/images/development/image-plan.mjs
// parseApiFoundationArtifactRef (re-implemented; no cross-package import).
const API_ARTIFACT_REF =
  /^offscreen-dev-workspace:api-foundation-([a-f0-9]{64})$/;
const AGENT_ARTIFACT_REF = /^offscreen-dev-workspace:agent-([a-f0-9]{64})$/;
const UNSIGNED_DECIMAL = /^(0|[1-9][0-9]*)$/;
const POSITIVE_DECIMAL = /^[1-9][0-9]*$/;

export class ApiFoundationError extends Error {
  /**
   * @param {string} id
   * @param {string} message
   */
  constructor(id, message) {
    super(message);
    this.name = 'ApiFoundationError';
    this.id = id;
  }
}

/**
 * @param {string} id
 * @param {string} message
 * @returns {never}
 */
function fail(id, message) {
  throw new ApiFoundationError(id, message);
}

/** @param {string} message @returns {never} */
function invalid(message) {
  return fail('api-foundation-invalid', message);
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
  if (!isPlainObject(value)) invalid(`${label} must be an object.`);
  const actual = Object.keys(/** @type {object} */ (value)).sort();
  if (actual.length !== keys.length || actual.some((k, i) => k !== keys[i])) {
    invalid(`${label} must contain exactly: ${keys.join(', ')}.`);
  }
}

/** @param {unknown} v */
export function isCanonicalUuid(v) {
  return typeof v === 'string' && UUID.test(v);
}

/** @param {any} value */
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {unknown} a @param {unknown} b */
function sameJson(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** @param {any} v @returns {any} key-sorted deep copy for stable comparison */
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canonical(v[k]);
    return out;
  }
  return v;
}

/** @param {unknown} ref @returns {string | null} full fingerprint or null */
export function parseApiFoundationRef(ref) {
  if (typeof ref !== 'string') return null;
  const m = API_ARTIFACT_REF.exec(ref);
  return m ? m[1] : null;
}

/**
 * Strict API artifact binding: exact {ref,fingerprint,digest,nodes}; every
 * node carries a complete identity whose targetDigest equals the receipt
 * digest (a matching configId alone is never enough). `admittedNodes`, when
 * supplied from the corrected distribution receipt, must equal the node set.
 *
 * @param {unknown} binding
 * @param {{ admittedNodes?: readonly string[] }} [options]
 */
export function validateApiFoundationBinding(binding, options = {}) {
  assertExactKeys(binding, BINDING_KEYS, 'apiFoundation.binding');
  const b = /** @type {Record<string, any>} */ (binding);
  if (typeof b.fingerprint !== 'string' || !SHA256_HEX.test(b.fingerprint)) {
    invalid('binding.fingerprint must be 64 lowercase hex.');
  }
  if (parseApiFoundationRef(b.ref) !== b.fingerprint) {
    invalid(
      'binding.ref must be offscreen-dev-workspace:api-foundation-<fingerprint>.',
    );
  }
  if (typeof b.digest !== 'string' || !SHA256_ID.test(b.digest)) {
    invalid('binding.digest must be sha256:<64 hex>.');
  }
  if (!isPlainObject(b.nodes)) invalid('binding.nodes must be an object.');
  const names = Object.keys(b.nodes).sort();
  if (names.length === 0) invalid('binding.nodes must not be empty.');
  if (options.admittedNodes) {
    const expected = [...options.admittedNodes].sort();
    if (
      expected.length !== names.length ||
      expected.some((n, i) => n !== names[i])
    ) {
      invalid('binding.nodes do not match the exact admitted dev nodes.');
    }
  }
  for (const name of names) {
    if (!NODE_NAME.test(name)) invalid(`binding node name invalid: ${name}`);
    const node = b.nodes[name];
    assertExactKeys(node, NODE_KEYS, `binding.nodes.${name}`);
    for (const key of NODE_KEYS) {
      if (typeof node[key] !== 'string' || !SHA256_ID.test(node[key])) {
        invalid(`binding.nodes.${name}.${key} must be sha256:<64 hex>.`);
      }
    }
    if (node.targetDigest !== b.digest) {
      invalid(
        `binding.nodes.${name}.targetDigest differs from the receipt digest.`,
      );
    }
  }
  return deepFreeze(structuredClone(b));
}

/**
 * Exact compatible Worker identity retained by the API record.
 *
 * @param {unknown} wb
 */
export function validateApiFoundationWorkerBinding(wb) {
  assertExactKeys(wb, WORKER_BINDING_KEYS, 'apiFoundation.workerBinding');
  const w = /** @type {Record<string, any>} */ (wb);
  if (!isCanonicalUuid(w.deploymentUid)) {
    invalid('workerBinding.deploymentUid must be a canonical UUID.');
  }
  if (typeof w.ref !== 'string' || !AGENT_ARTIFACT_REF.test(w.ref)) {
    invalid('workerBinding.ref must be an exact agent artifact ref.');
  }
  if (typeof w.digest !== 'string' || !SHA256_ID.test(w.digest)) {
    invalid('workerBinding.digest must be sha256:<64 hex>.');
  }
  if (typeof w.bundleSha256 !== 'string' || !SHA256_HEX.test(w.bundleSha256)) {
    invalid('workerBinding.bundleSha256 must be 64 lowercase hex.');
  }
  if (!isCanonicalUuid(w.temporalNamespaceId)) {
    invalid('workerBinding.temporalNamespaceId must be a canonical UUID.');
  }
  return deepFreeze(structuredClone(w));
}

/**
 * Registry-held journal checkpoint (JOURNAL-CUSTODY section 1).
 *
 * @param {unknown} journal
 */
export function validateApiFoundationJournal(journal) {
  assertExactKeys(journal, JOURNAL_KEYS, 'apiFoundation.journal');
  const j = /** @type {Record<string, any>} */ (journal);
  if (typeof j.device !== 'string' || !UNSIGNED_DECIMAL.test(j.device)) {
    invalid('journal.device must be a canonical unsigned decimal string.');
  }
  if (typeof j.inode !== 'string' || !POSITIVE_DECIMAL.test(j.inode)) {
    invalid('journal.inode must be a canonical positive decimal string.');
  }
  if (
    !Number.isSafeInteger(j.records) ||
    j.records < 1 ||
    j.records > API_FOUNDATION_MAX_JOURNAL_RECORDS
  ) {
    invalid(
      `journal.records must be an integer 1..${API_FOUNDATION_MAX_JOURNAL_RECORDS}.`,
    );
  }
  if (
    !Number.isSafeInteger(j.bytes) ||
    j.bytes < 1 ||
    j.bytes > API_FOUNDATION_MAX_JOURNAL_BYTES
  ) {
    invalid(
      `journal.bytes must be an integer 1..${API_FOUNDATION_MAX_JOURNAL_BYTES}.`,
    );
  }
  // Every record is at least one byte plus its LF.
  if (j.bytes < j.records * 2) {
    invalid('journal.bytes cannot hold the declared record count.');
  }
  if (typeof j.sha256 !== 'string' || !SHA256_HEX.test(j.sha256)) {
    invalid('journal.sha256 must be 64 lowercase hex.');
  }
  return deepFreeze(structuredClone(j));
}

/**
 * True only for the header-only checkpoint (records exactly 1).
 * @param {any} journal
 */
export function isHeaderOnlyJournal(journal) {
  return isPlainObject(journal) && journal.records === 1;
}

/**
 * Strict record validation. Returns the (same) record on success.
 *
 * @param {unknown} record
 * @param {{ admittedNodes?: readonly string[] }} [options]
 */
export function validateApiFoundationRecord(record, options = {}) {
  assertExactKeys(record, RECORD_KEYS, 'apiFoundation');
  const r = /** @type {Record<string, any>} */ (record);
  if (r.version !== API_FOUNDATION_RECORD_VERSION) {
    invalid('apiFoundation.version must be 1.');
  }
  if (!API_FOUNDATION_PHASES.includes(r.phase)) {
    invalid(`apiFoundation.phase is not recognized: ${String(r.phase)}`);
  }
  if (!isCanonicalUuid(r.namespaceUid)) {
    invalid('namespaceUid must be a canonical UUID.');
  }
  if (!isCanonicalUuid(r.temporalNamespaceId)) {
    invalid('temporalNamespaceId must be a canonical UUID.');
  }
  if (r.deploymentUid !== null && !isCanonicalUuid(r.deploymentUid)) {
    invalid('deploymentUid must be null or a canonical UUID.');
  }
  if (typeof r.createAttemptId !== 'string' || !UUID_V4.test(r.createAttemptId)) {
    invalid('createAttemptId must be a UUIDv4.');
  }
  if (
    r.desiredReplicas !== 0 &&
    r.desiredReplicas !== 1 &&
    r.desiredReplicas !== 3
  ) {
    invalid('desiredReplicas must be 0, 1 or 3.');
  }
  if (
    r.manifestSha256 !== null &&
    (typeof r.manifestSha256 !== 'string' || !SHA256_HEX.test(r.manifestSha256))
  ) {
    invalid('manifestSha256 must be null or 64 lowercase hex.');
  }
  if (r.binding !== null) validateApiFoundationBinding(r.binding, options);
  if (r.workerBinding !== null) {
    validateApiFoundationWorkerBinding(r.workerBinding);
    if (r.workerBinding.temporalNamespaceId !== r.temporalNamespaceId) {
      invalid('workerBinding.temporalNamespaceId must equal the record namespace.');
    }
  }
  validateApiFoundationJournal(r.journal);

  const uid = r.deploymentUid;
  const phase = r.phase;
  switch (phase) {
    case 'prepare-pending':
      if (r.desiredReplicas === 0) {
        invalid('prepare-pending requires desiredReplicas 1 or 3.');
      }
      if (uid === null) {
        if (r.binding !== null || r.manifestSha256 !== null) {
          invalid('first prepare-pending carries no binding or manifest.');
        }
        // workerBinding stays null until an acknowledged Worker exists.
      } else if (r.binding === null || r.workerBinding === null) {
        invalid(
          'prepare-pending for a known deployment retains its binding and Worker binding.',
        );
      }
      break;
    case 'create-pending':
      if (r.desiredReplicas === 0) {
        invalid('create-pending requires desiredReplicas 1 or 3.');
      }
      if (uid !== null) invalid('create-pending cannot carry a deployment UID.');
      if (r.binding === null || r.workerBinding === null) {
        invalid('create-pending requires the full binding and workerBinding.');
      }
      if (r.manifestSha256 !== null) {
        invalid('create-pending has no manifest yet.');
      }
      break;
    case 'parked':
      if (r.desiredReplicas !== 0) invalid('parked requires desiredReplicas 0.');
      if (uid === null || r.binding === null || r.workerBinding === null) {
        invalid('parked requires deployment UID, binding and workerBinding.');
      }
      // manifestSha256 retains an established manifest; null only if none yet.
      break;
    case 'activation-pending':
    case 'active':
      if (r.desiredReplicas === 0) {
        invalid(`${phase} requires desiredReplicas 1 or 3.`);
      }
      if (uid === null || r.binding === null || r.workerBinding === null) {
        invalid(`${phase} requires deployment UID, binding and workerBinding.`);
      }
      if (r.manifestSha256 === null) invalid(`${phase} requires manifestSha256.`);
      break;
    case 'park-incomplete':
      // Retains every known identity; uncertainty is never an invented UID.
      if (uid === null && r.binding === null) {
        invalid(
          'park-incomplete without a UID must retain the unresolved create binding.',
        );
      }
      if (r.binding !== null && r.workerBinding === null) {
        invalid('park-incomplete with a binding retains the Worker binding.');
      }
      if (uid !== null && r.binding === null) {
        invalid('park-incomplete with a UID retains its binding.');
      }
      break;
    default:
      break;
  }
  return record;
}

/** @param {any} r */
function isUnresolvedCreate(r) {
  return (
    r.phase === 'create-pending' ||
    (r.phase === 'park-incomplete' && r.deploymentUid === null)
  );
}

/**
 * Explicit same-phase journal checkpoint advance (JOURNAL-CUSTODY section 1/2):
 * all non-journal fields identical, same device/inode, records exactly +1,
 * bytes strictly larger and within bounds.
 *
 * @param {any} c validated current record
 * @param {any} n validated next record
 */
export function assertApiFoundationJournalAdvance(c, n) {
  const refuse = (/** @type {string} */ why) =>
    fail('api-foundation-transition', why);
  const { journal: cj, ...cRest } = c;
  const { journal: nj, ...nRest } = n;
  if (!sameJson(cRest, nRest)) {
    refuse('journal advance cannot change phase or any other field.');
  }
  if (cj.device !== nj.device || cj.inode !== nj.inode) {
    refuse('journal device/inode are immutable.');
  }
  if (nj.records !== cj.records + 1) {
    refuse('journal advance must add exactly one record.');
  }
  if (nj.bytes <= cj.bytes) {
    refuse('journal advance must strictly grow bytes.');
  }
}

/**
 * Pure transition check. `current`/`next` are a record or null (absent);
 * undefined is unknown and refused.
 * Throws ApiFoundationError('api-foundation-transition' | 'api-foundation-pending').
 *
 * Options (all must be proven by the caller under the same slot lock):
 * - `noUnknownMutation`: no unknown mutation/create/dispatch occurred; needed
 *   to return prepare-pending to parked or absent.
 * - `headerOnlyPreEffect`: additionally required for rollback to absent;
 *   the journal must be the exact header-only checkpoint and no optional
 *   resource, mission or create/dispatch exists.
 * - `journalAdvance`: same-phase checkpoint advance only.
 *
 * @param {object | null} current
 * @param {object | null} next
 * @param {{ noUnknownMutation?: boolean, headerOnlyPreEffect?: boolean, journalAdvance?: boolean }} [options]
 */
export function assertApiFoundationTransition(current, next, options = {}) {
  /** @type {any} */
  const c = current;
  /** @type {any} */
  const n = next;
  const refuse = (/** @type {string} */ why) =>
    fail('api-foundation-transition', why);
  const pending = (/** @type {string} */ why) =>
    fail('api-foundation-pending', why);

  if (c === undefined || n === undefined) {
    refuse('absent (null) and unknown (undefined) records are different.');
  }
  if (c !== null) validateApiFoundationRecord(c);
  if (n !== null) validateApiFoundationRecord(n);

  if (c === null) {
    if (n === null) return;
    if (
      n.phase !== 'prepare-pending' ||
      n.deploymentUid !== null ||
      !isHeaderOnlyJournal(n.journal)
    ) {
      refuse(
        'first admission must persist prepare-pending with no UID and the header-only journal.',
      );
    }
    return;
  }

  if (options.journalAdvance === true) {
    if (n === null) refuse('journal advance cannot clear the record.');
    assertApiFoundationJournalAdvance(c, n);
    return;
  }

  if (n === null) {
    if (isUnresolvedCreate(c)) pending('unresolved create custody cannot be cleared.');
    if (
      c.phase === 'prepare-pending' &&
      c.deploymentUid === null &&
      c.binding === null &&
      options.noUnknownMutation === true &&
      options.headerOnlyPreEffect === true &&
      isHeaderOnlyJournal(c.journal)
    ) {
      return;
    }
    refuse(
      'absent state is reachable only from a first prepare-pending proven header-only and free of unknown mutation.',
    );
  }

  // Ordinary transitions never touch the journal.
  if (!sameJson(c.journal, n.journal)) {
    refuse('journal checkpoint is preserved byte-for-byte by ordinary transitions.');
  }

  // Unknown or ambiguous custody is never replaced or advanced here.
  if (isUnresolvedCreate(c) && !sameJson(c, n)) {
    if (n.phase === 'create-pending' || c.phase === 'park-incomplete') {
      pending(
        'unresolved create custody requires a separate operator recovery decision.',
      );
    }
  }

  // Immutable identity.
  for (const key of ['namespaceUid', 'temporalNamespaceId', 'createAttemptId']) {
    if (c[key] !== n[key]) refuse(`${key} is immutable.`);
  }
  if (c.deploymentUid !== null && c.deploymentUid !== n.deploymentUid) {
    refuse('deploymentUid is immutable once acknowledged.');
  }
  if (c.binding !== null && !sameJson(c.binding, n.binding)) {
    refuse(
      'a recorded binding is frozen; changed artifacts need a separate compatibility route.',
    );
  }
  if (c.workerBinding !== null && !sameJson(c.workerBinding, n.workerBinding)) {
    refuse('a recorded Worker binding is frozen.');
  }
  if (c.manifestSha256 !== null && c.manifestSha256 !== n.manifestSha256) {
    refuse('an established manifest hash is frozen.');
  }
  const same = (/** @type {string} */ k) => sameJson(c[k], n[k]);

  if (sameJson(c, n)) return;

  switch (`${c.phase}>${n.phase}`) {
    case 'parked>prepare-pending':
      return;
    case 'prepare-pending>create-pending':
      if (c.deploymentUid !== null) refuse('a known deployment is never created again.');
      if (c.binding !== null) refuse('first create requires the binding to be newly recorded.');
      if (!same('desiredReplicas')) refuse('create-pending retains the prepared intent.');
      return;
    case 'prepare-pending>activation-pending':
      if (c.deploymentUid === null) refuse('activation requires an acknowledged deployment UID.');
      if (!same('desiredReplicas')) refuse('activation retains the prepared replica count.');
      return;
    case 'prepare-pending>parked':
      if (options.noUnknownMutation !== true || c.deploymentUid === null) {
        refuse('returning to parked requires a known deployment and proof of no unknown mutation.');
      }
      return;
    case 'prepare-pending>park-incomplete':
      if (c.deploymentUid === null) refuse('park-incomplete from an unprepared create is not representable.');
      if (!same('desiredReplicas')) refuse('park-incomplete retains the last desired count.');
      return;
    case 'create-pending>activation-pending':
      if (n.deploymentUid === null) refuse('acknowledgment requires the exact created UID.');
      if (!same('desiredReplicas')) refuse('acknowledgment retains the intended count.');
      return;
    case 'create-pending>parked':
      if (n.deploymentUid === null) refuse('acknowledgment requires the exact created UID.');
      return;
    case 'create-pending>park-incomplete':
      if (!same('desiredReplicas')) refuse('park-incomplete retains the last desired count.');
      return;
    case 'activation-pending>active':
      if (!same('desiredReplicas') || !same('manifestSha256')) refuse('active retains the activation intent.');
      return;
    case 'activation-pending>park-incomplete':
    case 'active>park-incomplete':
      if (!same('desiredReplicas') || !same('manifestSha256')) refuse('park-incomplete retains last desired count and manifest.');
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
 * Exact Worker compatibility: when the API record knows a Worker binding,
 * the supplied Worker record must be the same acknowledged deployment,
 * artifact and namespace. Pure; `workerRecord` is the validated agentWorker
 * record (or null when absent).
 *
 * @param {any} apiRecord
 * @param {any} workerRecord
 */
export function assertApiFoundationWorkerCompatible(apiRecord, workerRecord) {
  const refuse = (/** @type {string} */ why) =>
    fail('api-foundation-worker-mismatch', why);
  if (apiRecord === undefined || workerRecord === undefined) {
    refuse('absent (null) and unknown (undefined) records are different.');
  }
  if (apiRecord === null) return;
  if (workerRecord !== null) {
    if (workerRecord.namespaceUid !== apiRecord.namespaceUid) refuse('namespaceUid differs from the Worker record.');
    if (workerRecord.temporalNamespaceId !== apiRecord.temporalNamespaceId) refuse('temporalNamespaceId differs from the Worker record.');
  }
  const wb = apiRecord.workerBinding;
  if (wb === null) return;
  if (workerRecord === null) refuse('API record knows a Worker binding but the Worker record is absent.');
  const wbind = workerRecord.binding;
  if (
    workerRecord.deploymentUid !== wb.deploymentUid ||
    wbind === null ||
    wbind.ref !== wb.ref ||
    wbind.digest !== wb.digest ||
    wbind.bundleSha256 !== wb.bundleSha256
  ) {
    refuse('Worker deployment/artifact differs from the retained workerBinding.');
  }
}

/**
 * Unresolved create/prepare/park custody (mirrors agentWorkerHoldsUnresolvedCustody).
 * @param {any} record
 * @returns {boolean}
 */
export function apiFoundationHoldsUnresolvedCustody(record) {
  return (
    record !== null &&
    record !== undefined &&
    (isUnresolvedCreate(record) ||
      record.phase === 'prepare-pending' ||
      record.phase === 'park-incomplete')
  );
}

/**
 * Any non-null record retains the exclusive API mutation lane; only proven
 * header-only pre-effect rollback to absent releases it.
 * @param {any} record
 * @returns {boolean}
 */
export function apiFoundationHoldsExclusiveLane(record) {
  return record !== null && record !== undefined;
}
