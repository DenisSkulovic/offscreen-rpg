/**
 * API-E1-15 T01 | operator journal file custody and strict read.
 *
 * Contract owner: work/changes/open/api-foundation/JOURNAL-CUSTODY.md sections 1-2.
 * This module owns only the private journal FILE: fresh header initialization,
 * strict bounded read, exact comparison with the registry-held checkpoint and
 * explicit descriptor custody. It never writes the registry, never recreates,
 * adopts, truncates or rewrites an existing journal, and never acquires the slot
 * lock (the caller, API-E1-16, holds it; there is no recursive lock).
 *
 * T02 adds the typed record validation, the intent/settlement fold with its
 * reserved-capacity model, and `appendCommitted` (full write + fsync + durable
 * registry checkpoint CAS before anything is credited or dispatched). The handle
 * is poisoned on any uncertainty. Nothing here logs record content.
 */

import { createHash, randomUUID } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  API_FOUNDATION_MAX_JOURNAL_BYTES,
  API_FOUNDATION_MAX_JOURNAL_RECORDS,
  isCanonicalUuid,
  validateApiFoundationRecord,
  validateApiFoundationWorkerBinding,
} from '../domain/dev-api-foundation.mjs';
import { environmentSessionRoot } from '../domain/dev-environment-session.mjs';
import {
  compareAndWriteApiFoundation,
  isDnsSafeSlotId,
  readApiFoundationRecord,
  refusal,
} from '../domain/dev-worktree-registry.mjs';
import { parseStrictJson } from '../domain/dev-strict-json.mjs';

export const API_JOURNAL_DIRNAME = 'api-foundation-receipts';
export const API_JOURNAL_MAX_RECORD_BYTES = 65536;
export const API_JOURNAL_MAX_BYTES = API_FOUNDATION_MAX_JOURNAL_BYTES;
export const API_JOURNAL_MAX_RECORDS = API_FOUNDATION_MAX_JOURNAL_RECORDS;
export const API_JOURNAL_FILE_MODE = 0o600;
export const API_JOURNAL_DIR_MODE = 0o700;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RECORD_TYPE = /^[a-z][a-z0-9-]{0,63}$/;
const HEADER_KEYS = [
  'v',
  'n',
  'type',
  'slotId',
  'namespaceUid',
  'temporalNamespaceId',
  'createAttemptId',
];

/** Process-wide exclusive custody of open journal files (keyed by path). */
const openPaths = new Set();

const fail = (id, message) => refusal(id, message ?? id);

// ------------------------------------------------------------------ helpers

/** @returns {string} */
export function apiJournalDirectory(registryRoot) {
  return join(environmentSessionRoot(registryRoot), API_JOURNAL_DIRNAME);
}

/** @returns {string} */
export function apiJournalPath(registryRoot, slotId) {
  if (!isDnsSafeSlotId(slotId)) {
    throw fail('api-journal-slot', 'Journal slot id is not a canonical slot id.');
  }
  return join(apiJournalDirectory(registryRoot), `${slotId}.jsonl`);
}

function assertSlotLock(slotLock, registryRoot, slotId) {
  if (
    !slotLock ||
    typeof slotLock.isHeld !== 'function' ||
    slotLock.slotId !== slotId ||
    slotLock.registryRoot !== resolve(registryRoot) ||
    !slotLock.isHeld()
  ) {
    throw fail(
      'api-journal-slot-lock',
      `The held slot operation lock for ${slotId} is required.`,
    );
  }
}

const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');

/** Canonical header bytes: exact key order, one LF, UTF-8, no BOM. */
export function encodeApiJournalHeader(fields) {
  const header = {
    v: 1,
    n: 0,
    type: 'header',
    slotId: fields.slotId,
    namespaceUid: fields.namespaceUid,
    temporalNamespaceId: fields.temporalNamespaceId,
    createAttemptId: fields.createAttemptId,
  };
  return Buffer.from(`${JSON.stringify(header)}\n`, 'utf8');
}

function currentUid() {
  return typeof process.getuid === 'function' ? BigInt(process.getuid()) : null;
}

function constantsOf(fsx) {
  return fsx.constants ?? nodeFs.constants;
}

function identityOf(stat) {
  return { device: stat.dev.toString(10), inode: stat.ino.toString(10) };
}

function assertPrivateDirectory(fsx, dir) {
  let st;
  try {
    st = fsx.lstatSync(dir, { bigint: true });
  } catch {
    throw fail('api-journal-directory', 'Journal directory is missing or unreadable.');
  }
  const uid = currentUid();
  if (
    !st.isDirectory() ||
    (uid !== null && st.uid !== uid) ||
    Number(st.mode & 0o777n) !== API_JOURNAL_DIR_MODE
  ) {
    throw fail(
      'api-journal-directory',
      'Journal directory must be a real owner-private 0700 directory.',
    );
  }
}

/** fstat of an open descriptor plus lstat of the path must be one regular private file. */
function assertDescriptorIsJournal(fsx, fd, path) {
  const fst = fsx.fstatSync(fd, { bigint: true });
  let lst;
  try {
    lst = fsx.lstatSync(path, { bigint: true });
  } catch {
    throw fail('api-journal-replaced', 'Journal path is missing or unreadable.');
  }
  const uid = currentUid();
  if (!fst.isFile() || !lst.isFile() || lst.isSymbolicLink()) {
    throw fail('api-journal-nonregular', 'Journal must be a regular, non-symlink file.');
  }
  if (fst.nlink !== 1n || lst.nlink !== 1n) {
    throw fail('api-journal-hardlink', 'Journal must have exactly one link.');
  }
  if (uid !== null && (fst.uid !== uid || lst.uid !== uid)) {
    throw fail('api-journal-owner', 'Journal must be owned by the current user.');
  }
  if (
    Number(fst.mode & 0o777n) !== API_JOURNAL_FILE_MODE ||
    Number(lst.mode & 0o777n) !== API_JOURNAL_FILE_MODE
  ) {
    throw fail('api-journal-mode', 'Journal must have mode 0600.');
  }
  if (fst.dev !== lst.dev || fst.ino !== lst.ino) {
    throw fail('api-journal-replaced', 'Journal path no longer names the open descriptor.');
  }
  if (fst.ino <= 0n) throw fail('api-journal-identity', 'Journal inode is not positive.');
  return fst;
}

/** Bounded read of the whole descriptor from offset 0; refuses anything not exactly `size`. */
function readWholeDescriptor(fsx, fd, size) {
  if (size < 1n) throw fail('api-journal-empty', 'Journal is empty.');
  if (size > BigInt(API_JOURNAL_MAX_BYTES)) {
    throw fail('api-journal-too-large', 'Journal exceeds the byte bound.');
  }
  const want = Number(size);
  const buf = Buffer.alloc(want + 1);
  let total = 0;
  while (total < buf.length) {
    const n = fsx.readSync(fd, buf, total, buf.length - total, total);
    if (!Number.isInteger(n) || n < 0) throw fail('api-journal-read', 'Journal read failed.');
    if (n === 0) break;
    total += n;
  }
  if (total !== want) {
    throw fail('api-journal-size-changed', 'Journal size changed while being read.');
  }
  return buf.subarray(0, want);
}

/**
 * Strict parse of complete journal bytes (pure). Header must be byte-exact for
 * `expected`; every later record needs exact `v:1`, contiguous `n`, a `type`
 * string and <= 64 KiB including LF. Typed validation is T02's fold.
 *
 * @param {Buffer} bytes
 * @param {{slotId:string,namespaceUid:string,temporalNamespaceId:string,createAttemptId:string}} expected
 */
export function parseApiJournalBytes(bytes, expected) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > API_JOURNAL_MAX_BYTES) {
    throw fail('api-journal-size', 'Journal byte length is out of bounds.');
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw fail('api-journal-bom', 'Journal must not start with a BOM.');
  }
  if (bytes[bytes.length - 1] !== 0x0a) {
    throw fail('api-journal-partial', 'Journal has no final LF (partial trailing record).');
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw fail('api-journal-utf8', 'Journal is not valid UTF-8.');
  }
  const lines = text.split('\n');
  lines.pop(); // empty tail after the final LF
  if (lines.length < 1 || lines.length > API_JOURNAL_MAX_RECORDS) {
    throw fail('api-journal-records', 'Journal record count is out of bounds.');
  }
  const headerBytes = encodeApiJournalHeader(expected);
  if (!bytes.subarray(0, headerBytes.length).equals(headerBytes)) {
    throw fail('api-journal-header', 'Journal header is not the exact bound header.');
  }
  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (Buffer.byteLength(lines[i], 'utf8') + 1 > API_JOURNAL_MAX_RECORD_BYTES) {
      throw fail('api-journal-record-size', 'Journal record exceeds 64 KiB.');
    }
    let rec;
    try {
      rec = parseStrictJson(lines[i]);
    } catch {
      throw fail('api-journal-record', `Journal record ${i} is not strict JSON.`);
    }
    if (
      rec === null ||
      typeof rec !== 'object' ||
      Array.isArray(rec) ||
      rec.v !== 1 ||
      rec.n !== i ||
      typeof rec.type !== 'string' ||
      !(i === 0 ? rec.type === 'header' : RECORD_TYPE.test(rec.type) && rec.type !== 'header')
    ) {
      throw fail('api-journal-record', `Journal record ${i} has an invalid envelope.`);
    }
    if (i === 0) {
      const keys = Object.keys(rec);
      if (keys.length !== HEADER_KEYS.length || keys.some((k, j) => k !== HEADER_KEYS[j])) {
        throw fail('api-journal-header', 'Journal header keys are not exact.');
      }
    } else {
      records.push(rec);
    }
  }
  return Object.freeze({
    header: Object.freeze({ ...expected }),
    records: Object.freeze(records),
    recordCount: lines.length,
    byteLength: bytes.length,
  });
}

/** Registry-checkpoint shape for the exact bytes of a descriptor snapshot. */
export function computeApiJournalCheckpoint(stat, bytes, recordCount) {
  const { device, inode } = identityOf(stat);
  return {
    device,
    inode,
    records: recordCount,
    bytes: bytes.length,
    sha256: sha256Hex(bytes),
  };
}

function expectedHeaderOf(slotId, record) {
  return {
    slotId,
    namespaceUid: record.namespaceUid,
    temporalNamespaceId: record.temporalNamespaceId,
    createAttemptId: record.createAttemptId,
  };
}

/**
 * Read and exactly verify the journal through one already-open descriptor.
 * Compares file identity and complete bytes with the registry checkpoint.
 */
function verifyDescriptor(fsx, fd, path, expectedHeader, checkpoint) {
  const before = assertDescriptorIsJournal(fsx, fd, path);
  const bytes = readWholeDescriptor(fsx, fd, before.size);
  const after = assertDescriptorIsJournal(fsx, fd, path);
  if (after.size !== before.size || after.dev !== before.dev || after.ino !== before.ino) {
    throw fail('api-journal-size-changed', 'Journal changed while being read.');
  }
  const parsed = parseApiJournalBytes(bytes, expectedHeader);
  const fold = Object.freeze({
    ...parsed,
    state: foldApiJournalRecords(parsed.records, expectedHeader, bytes.length),
  });
  const actual = computeApiJournalCheckpoint(after, bytes, fold.recordCount);
  if (checkpoint !== undefined && !isDeepStrictEqual(actual, checkpoint)) {
    throw fail(
      'api-journal-continuity',
      'Journal does not match the committed registry checkpoint (replaced, truncated, changed or extra suffix).',
    );
  }
  return { fold, checkpoint: actual, bytes };
}

function openNoFollow(fsx, path, writable) {
  const c = constantsOf(fsx);
  const flags =
    (writable ? c.O_RDWR | c.O_APPEND : c.O_RDONLY) | c.O_NOFOLLOW;
  try {
    return fsx.openSync(path, flags);
  } catch {
    throw fail('api-journal-open', 'Journal is missing, a symlink or unreadable.');
  }
}

function fsyncDirectory(fsx, dir) {
  const fd = fsx.openSync(dir, constantsOf(fsx).O_RDONLY | constantsOf(fsx).O_DIRECTORY);
  try {
    fsx.fsyncSync(fd);
  } finally {
    fsx.closeSync(fd);
  }
}

function writeFully(fsx, fd, buf) {
  let off = 0;
  while (off < buf.length) {
    const n = fsx.writeSync(fd, buf, off, buf.length - off);
    if (!Number.isInteger(n) || n <= 0) throw new Error('short write');
    off += n;
  }
}

function claimPath(path) {
  if (openPaths.has(path)) {
    throw fail('api-journal-busy', 'Journal is already open in this process.');
  }
  openPaths.add(path);
}

// ------------------------------------------------------------------ open

/**
 * Open the committed journal of a bound API record for verification (and, for
 * T02, append). Rereads the registry record under the caller-held slot lock,
 * strictly reads the file from the same descriptor, and requires exact
 * checkpoint equality. Never creates a file. The caller MUST call
 * `handle.close()` (or {@link closeApiJournal}); `appendCommitted` (T02)
 * threads `handle.record`/`handle.checkpoint`, not a stale registry record.
 *
 * @param {{registryRoot:string,slotId:string,slotLock:object,readOnly?:boolean,fs?:object}} options
 */
export function openApiJournal(options) {
  const { registryRoot, slotId, slotLock } = options;
  const fsx = options.fs ?? nodeFs;
  assertSlotLock(slotLock, registryRoot, slotId);
  const record = readApiFoundationRecord(registryRoot, slotId);
  if (record === null) {
    throw fail('api-journal-record-absent', 'No API record binds a journal for this slot.');
  }
  try {
    validateApiFoundationRecord(record);
  } catch {
    throw fail('api-journal-record-invalid', 'The bound API record is invalid.');
  }
  const path = apiJournalPath(registryRoot, slotId);
  assertPrivateDirectory(fsx, dirname(path));
  claimPath(path);
  let fd = null;
  try {
    fd = openNoFollow(fsx, path, options.readOnly !== true);
    const verified = verifyDescriptor(
      fsx,
      fd,
      path,
      expectedHeaderOf(slotId, record),
      record.journal,
    );
    // Registry must be unchanged across the file read (same held lock).
    const again = readApiFoundationRecord(registryRoot, slotId);
    if (!isDeepStrictEqual(again, record)) {
      throw fail('api-journal-continuity', 'Registry record changed during journal read.');
    }
    const handle = {
      slotId,
      registryRoot: resolve(registryRoot),
      slotLock,
      path,
      fs: fsx,
      fd,
      readOnly: options.readOnly === true,
      record,
      fold: verified.fold,
      checkpoint: verified.checkpoint,
      byteLength: verified.bytes.length,
      poisoned: false,
      closed: false,
      session: { opIds: new Set(), burstRemaining: 0 },
      close() {
        closeApiJournal(handle);
      },
    };
    fd = null;
    return handle;
  } catch (error) {
    if (fd !== null) {
      try {
        fsx.closeSync(fd);
      } catch {
        // descriptor close failure cannot improve the already failing result
      }
    }
    openPaths.delete(path);
    throw error;
  }
}

/** Explicit, idempotent descriptor release. */
export function closeApiJournal(handle) {
  if (!handle || handle.closed) return;
  handle.closed = true;
  openPaths.delete(handle.path);
  try {
    handle.fs.closeSync(handle.fd);
  } catch {
    // best effort; the handle is unusable either way
  }
}

/**
 * Re-verify an open handle against disk and the CURRENT registry record
 * (after own appends, before dispatch, after child close). Updates the handle's
 * record/fold/checkpoint only on exact success; poisons it on continuity failure.
 *
 * @param {object} handle
 * @param {{expectedRecord?: object}} [options] T02 passes the record it just committed.
 */
export function revalidateApiJournal(handle, options = {}) {
  if (!handle || handle.closed) throw fail('api-journal-closed', 'Journal handle is closed.');
  if (handle.poisoned) throw fail('api-journal-poisoned', 'Journal handle is poisoned.');
  assertSlotLock(handle.slotLock, handle.registryRoot, handle.slotId);
  try {
    const record = readApiFoundationRecord(handle.registryRoot, handle.slotId);
    if (record === null) throw fail('api-journal-record-absent', 'API record is absent.');
    if (options.expectedRecord !== undefined && !isDeepStrictEqual(record, options.expectedRecord)) {
      throw fail('api-journal-continuity', 'Registry record is not the expected record.');
    }
    const verified = verifyDescriptor(
      handle.fs,
      handle.fd,
      handle.path,
      expectedHeaderOf(handle.slotId, record),
      record.journal,
    );
    handle.record = record;
    handle.fold = verified.fold;
    handle.checkpoint = verified.checkpoint;
    handle.byteLength = verified.bytes.length;
    return handle;
  } catch (error) {
    handle.poisoned = true;
    throw error;
  }
}

/**
 * Read-only verification for admission/handoff/status consumers (13/14):
 * opens read-only, returns the validated record, fold and checkpoint, always closes.
 *
 * @param {{registryRoot:string,slotId:string,slotLock:object,fs?:object}} options
 */
export function verifyApiJournal(options) {
  const handle = openApiJournal({ ...options, readOnly: true });
  try {
    return Object.freeze({
      record: handle.record,
      fold: handle.fold,
      checkpoint: handle.checkpoint,
    });
  } finally {
    closeApiJournal(handle);
  }
}

// ------------------------------------------------------------------ init

function ensurePrivateDirectoryChain(fsx, dir) {
  const missing = [];
  let cur = resolve(dir);
  for (;;) {
    let st = null;
    try {
      st = fsx.lstatSync(cur, { bigint: true });
    } catch {
      st = null;
    }
    if (st !== null) {
      if (!st.isDirectory()) {
        throw fail('api-journal-directory', 'Journal directory path is not a directory.');
      }
      break;
    }
    missing.push(cur);
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const d of missing.reverse()) {
    fsx.mkdirSync(d, { mode: API_JOURNAL_DIR_MODE });
    fsyncDirectory(fsx, d);
    fsyncDirectory(fsx, dirname(d));
  }
  assertPrivateDirectory(fsx, dir);
}

/**
 * Create (or exactly reuse) the header-only journal of a fresh API lane, before
 * the paired prepare CAS. Only valid while NO API record exists for the slot.
 * New file: O_EXCL|O_NOFOLLOW 0600, full write, fsync file, fsync directory
 * (and any newly published directories), independent strict read-back. An
 * existing file is reused only if it is exactly a valid header-only journal for
 * this same scope (its createAttemptId wins); anything else refuses and is
 * never overwritten. Returns `{createAttemptId, journal}` where `journal` is
 * the verified header-only registry checkpoint for the prepare CAS.
 *
 * @param {{registryRoot:string,slotId:string,slotLock:object,namespaceUid:string,temporalNamespaceId:string,createAttemptId?:string,fs?:object}} options
 */
export function initializeFreshApiJournal(options) {
  const { registryRoot, slotId, slotLock, namespaceUid, temporalNamespaceId } = options;
  const fsx = options.fs ?? nodeFs;
  assertSlotLock(slotLock, registryRoot, slotId);
  for (const [k, v] of [['namespaceUid', namespaceUid], ['temporalNamespaceId', temporalNamespaceId]]) {
    if (typeof v !== 'string' || v.length < 1 || v.length > 253) {
      throw fail('api-journal-scope', `${k} must be a bounded non-empty string.`);
    }
  }
  const requested = options.createAttemptId ?? randomUUID();
  if (typeof requested !== 'string' || !UUID_V4.test(requested)) {
    throw fail('api-journal-attempt', 'createAttemptId must be a canonical UUIDv4.');
  }
  if (readApiFoundationRecord(registryRoot, slotId) !== null) {
    throw fail('api-journal-initialize-forbidden', 'An API record exists; initialization is forbidden.');
  }
  const path = apiJournalPath(registryRoot, slotId);
  const dir = dirname(path);
  claimPath(path);
  try {
    ensurePrivateDirectoryChain(fsx, dir);
    const c = constantsOf(fsx);
    let created = false;
    let fd = null;
    try {
      fd = fsx.openSync(
        path,
        c.O_WRONLY | c.O_CREAT | c.O_EXCL | c.O_NOFOLLOW,
        API_JOURNAL_FILE_MODE,
      );
      created = true;
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw fail('api-journal-create', 'Journal could not be created.');
      }
    }
    let attemptId = requested;
    if (created) {
      try {
        fsx.fchmodSync(fd, API_JOURNAL_FILE_MODE);
        writeFully(fsx, fd, encodeApiJournalHeader({
          slotId,
          namespaceUid,
          temporalNamespaceId,
          createAttemptId: requested,
        }));
        fsx.fsyncSync(fd);
      } catch {
        throw fail('api-journal-create', 'Journal header write or fsync failed; file left for inspection.');
      } finally {
        try {
          fsx.closeSync(fd);
        } catch {
          // close failure is surfaced by the read-back below if it matters
        }
      }
      try {
        fsyncDirectory(fsx, dir);
      } catch {
        throw fail('api-journal-create', 'Journal directory fsync failed.');
      }
    } else {
      // Existing file: only an exact header-only journal of this same scope.
      const rfd = openNoFollow(fsx, path, false);
      try {
        const st = assertDescriptorIsJournal(fsx, rfd, path);
        const bytes = readWholeDescriptor(fsx, rfd, st.size);
        const nl = bytes.indexOf(0x0a);
        let existing;
        try {
          existing = parseStrictJson(bytes.subarray(0, Math.max(nl, 0)).toString('utf8'));
        } catch {
          throw fail('api-journal-conflict', 'Existing journal has no valid header.');
        }
        if (
          nl !== bytes.length - 1 ||
          typeof existing?.createAttemptId !== 'string' ||
          !UUID_V4.test(existing.createAttemptId)
        ) {
          throw fail('api-journal-conflict', 'Existing journal is not an exact header-only journal.');
        }
        attemptId = existing.createAttemptId;
      } finally {
        fsx.closeSync(rfd);
      }
    }
    // Independent strict read-back against the exact scope (also rejects conflicts).
    const rfd = openNoFollow(fsx, path, false);
    try {
      const verified = verifyDescriptor(fsx, rfd, path, {
        slotId,
        namespaceUid,
        temporalNamespaceId,
        createAttemptId: attemptId,
      });
      if (verified.fold.recordCount !== 1) {
        throw fail('api-journal-conflict', 'Journal is not header-only.');
      }
      return Object.freeze({
        createAttemptId: attemptId,
        journal: Object.freeze(verified.checkpoint),
      });
    } finally {
      fsx.closeSync(rfd);
    }
  } finally {
    openPaths.delete(path);
  }
}

// ------------------------------------------------------- T02 typed records

export const API_JOURNAL_INPUT_LIMIT = 4096;
export const API_JOURNAL_COMPLETED_TEXT = '[synthetic] Hello, traveller.';
export const API_JOURNAL_MAX_BURST = 5;
/** Worst-case records one normal intent can still need: intent, unknown/ack, recovered ack, terminal. */
export const API_JOURNAL_INTENT_RESERVATION = 4;
/** Only statuses that prove the API never started a mission may settle an intent as refused. */
export const API_JOURNAL_REFUSED_CODES = Object.freeze([
  'admission-busy',
  'body-too-large',
  'invalid-request',
  'not-ready',
  'unsupported-media',
]);
/** The single verified duplicate-proof outcome; any other result stays unresolved forever. */
export const API_JOURNAL_DUPLICATE_OK_CODE = 'already-started';

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = /^[a-z][a-z0-9-]{0,63}$/;
const SHA256_ID = /^sha256:[0-9a-f]{64}$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TERMINAL_CODE = Object.freeze({
  failed: 'workflow-failed',
  cancelled: 'workflow-cancelled',
  terminated: 'workflow-terminated',
  'timed-out': 'workflow-timed-out',
});
const OBSERVATION_STATES = Object.freeze([
  'running',
  'completed',
  'denied',
  'failed',
  'cancelled',
  'terminated',
  'timed-out',
]);

// Canonical (emitted) key order per record type; reads require the exact set.
const KEYS = Object.freeze({
  intent: [
    'v', 'n', 'type', 'opId', 'missionId', 'workflowId', 'input', 'slotId',
    'namespaceUid', 'temporalNamespaceId', 'apiDeploymentUid', 'apiImageDigest',
    'workerBinding', 'podUid', 'at',
  ],
  ack: ['v', 'n', 'type', 'opId', 'at', 'runId'],
  unknown: ['v', 'n', 'type', 'opId', 'at', 'code'],
  refused: ['v', 'n', 'type', 'opId', 'at', 'code'],
  'not-dispatched': ['v', 'n', 'type', 'opId', 'at', 'code'],
  observation: ['v', 'n', 'type', 'opId', 'at', 'runId', 'state'],
  'duplicate-proof': ['v', 'n', 'type', 'opId', 'originalOpId', 'podUid', 'at'],
  'duplicate-result': ['v', 'n', 'type', 'opId', 'at', 'code'],
});
const WORKER_BINDING_ORDER = ['deploymentUid', 'ref', 'digest', 'bundleSha256', 'temporalNamespaceId'];

const bad = (message) => fail('api-journal-record-invalid', message);

function isPlain(v) {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
  );
}

function exactKeySet(v, keys, label) {
  if (!isPlain(v)) throw bad(`${label} must be an object.`);
  const actual = Object.keys(v).sort();
  const want = [...keys].sort();
  if (actual.length !== want.length || actual.some((k, i) => k !== want[i])) {
    throw bad(`${label} does not have the exact key set.`);
  }
}

function isWellFormed(str) {
  for (let i = 0; i < str.length; i += 1) {
    const u = str.charCodeAt(i);
    if (u >= 0xd800 && u <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return false;
      i += 1;
    } else if (u >= 0xdc00 && u <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** Same rule as the owner wire: nonblank, untrimmed preserved, <=4096 units, well-formed. */
export function isCanonicalSyntheticInput(input) {
  return (
    typeof input === 'string' &&
    input.length <= API_JOURNAL_INPUT_LIMIT &&
    input.trim().length > 0 &&
    isWellFormed(input)
  );
}

function checkAt(at) {
  if (typeof at !== 'string' || !AT.test(at) || Number.isNaN(Date.parse(at)) || new Date(at).toISOString() !== at) {
    throw bad('at must be a canonical UTC millisecond timestamp.');
  }
}

const isV4 = (v) => typeof v === 'string' && UUID_V4.test(v);

function checkOutcome(rec) {
  const { state } = rec;
  if (state === 'running') {
    exactKeySet(rec, KEYS.observation, 'observation');
  } else if (state === 'completed') {
    exactKeySet(rec, [...KEYS.observation, 'outcome'], 'observation');
    exactKeySet(rec.outcome, ['status', 'text', 'steps', 'toolCalls'], 'observation.outcome');
    const o = rec.outcome;
    if (o.status !== 'completed' || o.text !== API_JOURNAL_COMPLETED_TEXT || o.steps !== 1 || o.toolCalls !== 0) {
      throw bad('completed outcome is not the fixed synthetic outcome.');
    }
  } else if (state === 'denied') {
    exactKeySet(rec, [...KEYS.observation, 'outcome'], 'observation');
    exactKeySet(rec.outcome, ['status', 'code', 'steps', 'toolCalls'], 'observation.outcome');
    const o = rec.outcome;
    if (o.status !== 'denied' || typeof o.code !== 'string' || !CODE.test(o.code) || o.steps !== 0 || o.toolCalls !== 0) {
      throw bad('denied outcome is invalid.');
    }
  } else {
    exactKeySet(rec, [...KEYS.observation, 'code'], 'observation');
    if (rec.code !== TERMINAL_CODE[state]) throw bad('terminal code does not match its state.');
  }
}

/**
 * Pure exact-shape validation of one typed record against the journal scope.
 * Returns a canonical-key-order copy. Messages never contain record content.
 */
export function normalizeApiJournalRecord(rec, scope) {
  if (!isPlain(rec)) throw bad('record must be an object.');
  const keys = Object.hasOwn(KEYS, rec.type) ? KEYS[rec.type] : null;
  if (keys === null) throw bad('record type is not recognized.');
  if (rec.type === 'observation') {
    if (!OBSERVATION_STATES.includes(rec.state)) throw bad('observation state is not recognized.');
    checkOutcome(rec);
  } else {
    exactKeySet(rec, keys, rec.type);
  }
  if (rec.v !== 1 || !Number.isSafeInteger(rec.n) || rec.n < 1) throw bad('v/n are invalid.');
  checkAt(rec.at);
  if (!isV4(rec.opId)) throw bad('opId must be a canonical UUIDv4.');
  switch (rec.type) {
    case 'intent': {
      if (!isV4(rec.missionId)) throw bad('missionId must be a canonical UUIDv4.');
      if (rec.workflowId !== `agent-core-e1-${rec.missionId}`) throw bad('workflowId is not derived from missionId.');
      if (!isCanonicalSyntheticInput(rec.input)) throw bad('input is not canonical synthetic input.');
      if (rec.slotId !== scope.slotId) throw bad('slotId does not match the journal scope.');
      if (rec.namespaceUid !== scope.namespaceUid) throw bad('namespaceUid does not match the journal scope.');
      if (rec.temporalNamespaceId !== scope.temporalNamespaceId) {
        throw bad('temporalNamespaceId does not match the journal scope.');
      }
      if (!isCanonicalUuid(rec.apiDeploymentUid)) throw bad('apiDeploymentUid must be a canonical UUID.');
      if (typeof rec.apiImageDigest !== 'string' || !SHA256_ID.test(rec.apiImageDigest)) {
        throw bad('apiImageDigest must be sha256:<64 hex>.');
      }
      try {
        validateApiFoundationWorkerBinding(rec.workerBinding);
      } catch {
        throw bad('workerBinding is invalid.');
      }
      if (rec.workerBinding.temporalNamespaceId !== scope.temporalNamespaceId) {
        throw bad('workerBinding namespace does not match the journal scope.');
      }
      if (!isCanonicalUuid(rec.podUid)) throw bad('podUid must be a canonical UUID.');
      const wb = {};
      for (const k of WORKER_BINDING_ORDER) wb[k] = rec.workerBinding[k];
      return Object.freeze(canonicalOrder('intent', { ...rec, workerBinding: Object.freeze(wb) }));
    }
    case 'ack':
      if (typeof rec.runId !== 'string' || !RUN_ID.test(rec.runId)) throw bad('runId must be a canonical Run id.');
      return Object.freeze(canonicalOrder('ack', rec));
    case 'unknown':
    case 'not-dispatched':
    case 'duplicate-result':
      if (typeof rec.code !== 'string' || !CODE.test(rec.code)) throw bad('code must be a static code.');
      return Object.freeze(canonicalOrder(rec.type, rec));
    case 'refused':
      if (!API_JOURNAL_REFUSED_CODES.includes(rec.code)) {
        throw bad('refused requires a verified pre-effect refusal code.');
      }
      return Object.freeze(canonicalOrder('refused', rec));
    case 'observation': {
      if (typeof rec.runId !== 'string' || !RUN_ID.test(rec.runId)) throw bad('runId must be a canonical Run id.');
      const out = canonicalOrder('observation', rec);
      if (rec.outcome !== undefined) {
        out.outcome =
          rec.state === 'completed'
            ? { status: 'completed', text: rec.outcome.text, steps: rec.outcome.steps, toolCalls: rec.outcome.toolCalls }
            : { status: 'denied', code: rec.outcome.code, steps: rec.outcome.steps, toolCalls: rec.outcome.toolCalls };
      }
      if (rec.code !== undefined) out.code = rec.code;
      return Object.freeze(out);
    }
    case 'duplicate-proof':
      if (!isV4(rec.originalOpId) || rec.originalOpId === rec.opId) throw bad('originalOpId is invalid.');
      if (!isCanonicalUuid(rec.podUid)) throw bad('podUid must be a canonical UUID.');
      return Object.freeze(canonicalOrder('duplicate-proof', rec));
    default:
      throw bad('record type is not recognized.');
  }
}

function canonicalOrder(type, rec) {
  const out = {};
  for (const k of KEYS[type]) out[k] = rec[k];
  return out;
}

// --------------------------------------------------------------------- fold

const isTerminalState = (s) => s !== 'running';

function newState(scope, recordCount, byteLength) {
  return {
    scope: { slotId: scope.slotId, namespaceUid: scope.namespaceUid, temporalNamespaceId: scope.temporalNamespaceId },
    recordCount,
    byteLength,
    /** opId -> {intent, status: unsettled|unknown|ack|refused|not-dispatched, runId, code, terminal} */
    ops: new Map(),
    /** proof opId -> {proof, result: null | {code}} */
    proofs: new Map(),
    missionIds: new Set(),
    runIds: new Set(),
    opIds: new Set(),
  };
}

function usedIds(state, id) {
  return state.opIds.has(id) || state.missionIds.has(id);
}

function proofUnresolved(p) {
  return p.result === null || p.result.code !== API_JOURNAL_DUPLICATE_OK_CODE;
}

/** Counts that freeze new normal starts. */
export function apiJournalFreeze(state) {
  let unsettled = 0;
  let unknown = 0;
  for (const op of state.ops.values()) {
    if (op.status === 'unsettled') unsettled += 1;
    else if (op.status === 'unknown') unknown += 1;
  }
  let proofUnresolvedCount = 0;
  for (const p of state.proofs.values()) if (proofUnresolved(p)) proofUnresolvedCount += 1;
  return Object.freeze({
    unsettled,
    unknown,
    proofUnresolved: proofUnresolvedCount,
    frozen: unsettled + unknown + proofUnresolvedCount > 0,
  });
}

/** True only when a new normal mission may be admitted (no uncertainty at all). */
export function canStartNewApiMission(fold) {
  return !apiJournalFreeze(fold.state).frozen;
}

/** Worst-case records still owed to already-committed intents/proofs. */
export function apiJournalOutstandingRecords(state) {
  let out = 0;
  for (const op of state.ops.values()) {
    if (op.status === 'unsettled') out += 3;
    else if (op.status === 'unknown') out += 2;
    else if (op.status === 'ack' && op.terminal === null) out += 1;
  }
  for (const p of state.proofs.values()) if (p.result === null) out += 1;
  return out;
}

const refuseFold = (message) => fail('api-journal-fold', message);

/**
 * Apply one normalized record to a (mutable) fold state. Pure besides `state`.
 * Used for replay and for pre-validating an append on a clone.
 */
function applyRecord(state, rec) {
  if (rec.n !== state.recordCount) throw refuseFold('record number is not contiguous.');
  const op = rec.type === 'duplicate-proof' || rec.type === 'duplicate-result' || rec.type === 'intent'
    ? null
    : state.ops.get(rec.opId);
  switch (rec.type) {
    case 'intent': {
      if (usedIds(state, rec.opId) || usedIds(state, rec.missionId) || rec.opId === rec.missionId) {
        throw refuseFold('a known UUID is never reissued.');
      }
      const fz = apiJournalFreeze(state);
      if (fz.unknown > 0 || fz.proofUnresolved > 0) {
        throw refuseFold('unresolved uncertainty freezes every new start.');
      }
      state.opIds.add(rec.opId);
      state.missionIds.add(rec.missionId);
      state.ops.set(rec.opId, { intent: rec, status: 'unsettled', runId: null, code: null, terminal: null });
      break;
    }
    case 'ack': {
      if (!op || (op.status !== 'unsettled' && op.status !== 'unknown')) {
        throw refuseFold('ack requires an unsettled or unknown intent; a known ack is never overwritten.');
      }
      if (state.runIds.has(rec.runId)) throw refuseFold('a Run is bound to one operation only.');
      state.runIds.add(rec.runId);
      op.status = 'ack';
      op.runId = rec.runId;
      break;
    }
    case 'unknown':
      if (!op || op.status !== 'unsettled') throw refuseFold('unknown requires an unsettled intent.');
      op.status = 'unknown';
      op.code = rec.code;
      break;
    case 'refused':
    case 'not-dispatched':
      if (!op || op.status !== 'unsettled') {
        throw refuseFold(`${rec.type} requires an unsettled intent (never resolves unknown).`);
      }
      op.status = rec.type;
      op.code = rec.code;
      break;
    case 'observation': {
      if (!op || op.status !== 'ack') throw refuseFold('observation requires an acknowledged intent.');
      if (op.runId !== rec.runId) throw refuseFold('observation Run differs from the known Run.');
      if (!isTerminalState(rec.state)) throw refuseFold('running observations are never journaled.');
      if (op.terminal !== null) throw refuseFold('terminal observation is journaled exactly once.');
      op.terminal = rec;
      break;
    }
    case 'duplicate-proof': {
      const orig = state.ops.get(rec.originalOpId);
      if (!orig || orig.status !== 'ack') throw refuseFold('duplicate proof requires an acknowledged intent.');
      if (usedIds(state, rec.opId)) throw refuseFold('a known UUID is never reissued.');
      for (const p of state.proofs.values()) {
        if (p.proof.originalOpId === rec.originalOpId || p.result === null) {
          throw refuseFold('one duplicate proof per intent and none while one is pending.');
        }
      }
      state.opIds.add(rec.opId);
      state.proofs.set(rec.opId, { proof: rec, result: null });
      break;
    }
    case 'duplicate-result': {
      const p = state.proofs.get(rec.opId);
      if (!p || p.result !== null) throw refuseFold('duplicate result requires a pending proof.');
      p.result = { code: rec.code };
      break;
    }
    default:
      throw refuseFold('unrecognized record type.');
  }
  state.recordCount += 1;
}

/**
 * Pure strict fold of the parsed records (excluding the header). Throws a
 * refusal on any invalid typed record or illegal transition.
 */
export function foldApiJournalRecords(records, scope, byteLength = 0) {
  const state = newState(scope, 1, byteLength);
  for (const raw of records) {
    let rec;
    try {
      rec = normalizeApiJournalRecord(raw, scope);
    } catch (error) {
      throw refuseFold(`journal record ${raw?.n ?? '?'} is invalid (${error.id ?? 'error'}).`);
    }
    applyRecord(state, rec);
  }
  return state;
}

// ------------------------------------------------------------- append

function assertAppendReady(handle) {
  if (!handle || handle.closed) throw fail('api-journal-closed', 'Journal handle is closed.');
  if (handle.poisoned) throw fail('api-journal-poisoned', 'Journal handle is poisoned.');
  if (handle.readOnly) throw fail('api-journal-readonly', 'Journal handle is read-only.');
  assertSlotLock(handle.slotLock, handle.registryRoot, handle.slotId);
}

function assertIntentRoleBinding(rec, record) {
  const b = record.binding;
  if (
    record.phase !== 'active' ||
    record.deploymentUid === null ||
    b === null ||
    record.workerBinding === null ||
    rec.apiDeploymentUid !== record.deploymentUid ||
    rec.apiImageDigest !== b.digest ||
    !isDeepStrictEqual(rec.workerBinding, record.workerBinding)
  ) {
    throw fail('api-journal-role-binding', 'Intent does not match the current active API/Worker role binding.');
  }
}

function sameTerminal(prior, rec) {
  return (
    prior.runId === rec.runId &&
    prior.state === rec.state &&
    isDeepStrictEqual(prior.outcome, rec.outcome) &&
    prior.code === rec.code
  );
}

/**
 * Durably append one typed record and advance the registry checkpoint.
 *
 * Order: verify current exact bound checkpoint (disk + registry) -> validate
 * the record against the fold and capacity (no side effect; failures here do
 * not poison) -> full write -> fsync -> exact independent byte verification
 * -> single `journalAdvance` registry CAS (the registry publishes durably) ->
 * read back the exact next record and re-verify. Only then return. Any
 * failure after the first byte is written poisons the handle (no retry; a
 * written-but-unchecked suffix makes the next invocation refuse). The handle's
 * `record`/`checkpoint`/`fold` are replaced by the committed values; callers
 * must use the returned/handle record, never a stale one.
 *
 * Read-only outcomes are returned without writing: a `running` observation of
 * the known Run (no capacity consumed) and an identical terminal observation
 * already committed. A conflicting terminal observation or any different Run
 * refuses.
 *
 * @param {object} handle from openApiJournal (not readOnly)
 * @param {object} record typed record with n === handle.fold.recordCount
 * @param {{reserveIntents?: number}} [options] a burst declares its size on its FIRST intent
 * @returns {{appended: boolean, record: object, checkpoint: object, fold: object}}
 */
export function appendCommitted(handle, record, options = {}) {
  assertAppendReady(handle);
  revalidateApiJournal(handle); // exact bound checkpoint before anything (poisons on failure)
  const { fold, record: registryRecord } = handle;
  const scope = {
    slotId: handle.slotId,
    namespaceUid: registryRecord.namespaceUid,
    temporalNamespaceId: registryRecord.temporalNamespaceId,
  };
  const rec = normalizeApiJournalRecord(record, scope);
  const session = handle.session;
  const state = fold.state;

  // Read-only observation outcomes (no capacity, no write).
  if (rec.type === 'observation') {
    const op = state.ops.get(rec.opId);
    if (!op || op.status !== 'ack') throw fail('api-journal-fold', 'observation requires an acknowledged intent.');
    if (op.runId !== rec.runId) throw fail('api-journal-run-mismatch', 'Observation Run differs from the known Run.');
    if (!isTerminalState(rec.state)) {
      if (op.terminal !== null) {
        throw fail('api-journal-observation-conflict', 'Run is terminal; a running observation conflicts.');
      }
      return Object.freeze({ appended: false, record: handle.record, checkpoint: handle.checkpoint, fold: handle.fold });
    }
    if (op.terminal !== null) {
      if (!sameTerminal(op.terminal, rec)) {
        throw fail('api-journal-observation-conflict', 'Conflicting terminal observation.');
      }
      return Object.freeze({ appended: false, record: handle.record, checkpoint: handle.checkpoint, fold: handle.fold });
    }
  }

  let extraReserve = 0;
  let nextBurstRemaining = session.burstRemaining;
  if (rec.type === 'intent') {
    assertIntentRoleBinding(rec, registryRecord);
    const unsettled = [...state.ops.entries()].filter(([, o]) => o.status === 'unsettled');
    if (unsettled.length === 0) {
      const n = options.reserveIntents ?? 1;
      if (!Number.isInteger(n) || n < 1 || n > API_JOURNAL_MAX_BURST) {
        throw fail('api-journal-burst', 'reserveIntents must be an integer 1..5.');
      }
      extraReserve = API_JOURNAL_INTENT_RESERVATION * (n - 1);
      nextBurstRemaining = n - 1;
    } else if (session.burstRemaining > 0 && unsettled.every(([id]) => session.opIds.has(id))) {
      nextBurstRemaining = session.burstRemaining - 1;
    } else {
      throw fail('api-journal-frozen', 'An intent without settlement freezes every new start.');
    }
  } else if (rec.type === 'refused' || rec.type === 'not-dispatched') {
    // Positive zero-effect evidence exists only in the process that holds the intent.
    if (!session.opIds.has(rec.opId)) {
      throw fail('api-journal-frozen', `${rec.type} needs positive evidence from this session's own intent.`);
    }
  }

  const line = Buffer.from(`${JSON.stringify(rec)}\n`, 'utf8');
  if (line.length > API_JOURNAL_MAX_RECORD_BYTES) throw fail('api-journal-record-size', 'Record exceeds 64 KiB.');

  const next = structuredClone(state);
  applyRecord(next, rec);
  next.byteLength = handle.byteLength + line.length;
  const outstanding = apiJournalOutstandingRecords(next) + extraReserve;
  if (
    next.recordCount + outstanding > API_JOURNAL_MAX_RECORDS ||
    next.byteLength + outstanding * API_JOURNAL_MAX_RECORD_BYTES > API_JOURNAL_MAX_BYTES
  ) {
    throw fail('api-journal-capacity', 'Journal capacity (including reserved settlement room) is exhausted.');
  }

  const fsx = handle.fs;
  const before = handle.checkpoint;
  const beforeRecord = handle.record;
  try {
    // From the first byte on, any failure is uncertainty.
    writeFully(fsx, handle.fd, line);
    fsx.fsyncSync(handle.fd);
    const verified = verifyDescriptor(fsx, handle.fd, handle.path, expectedHeaderOf(handle.slotId, beforeRecord));
    const after = verified.checkpoint;
    const prefix = verified.bytes.subarray(0, before.bytes);
    if (
      after.device !== before.device ||
      after.inode !== before.inode ||
      after.records !== before.records + 1 ||
      after.bytes !== before.bytes + line.length ||
      sha256Hex(prefix) !== before.sha256 ||
      !verified.bytes.subarray(before.bytes).equals(line)
    ) {
      throw fail('api-journal-continuity', 'Journal bytes after append are not the exact prefix plus record.');
    }
    const nextRecord = { ...beforeRecord, journal: after };
    compareAndWriteApiFoundation({
      registryRoot: handle.registryRoot,
      slotId: handle.slotId,
      slotLock: handle.slotLock,
      expected: beforeRecord,
      next: nextRecord,
      journalAdvance: true,
    });
    const readback = readApiFoundationRecord(handle.registryRoot, handle.slotId);
    if (!isDeepStrictEqual(readback, nextRecord)) {
      throw fail('api-journal-continuity', 'Registry readback is not the committed next record.');
    }
    revalidateApiJournal(handle, { expectedRecord: nextRecord });
  } catch (error) {
    handle.poisoned = true;
    const uncertain = fail(
      'api-journal-append-uncertain',
      'Journal append or checkpoint outcome is uncertain; handle poisoned, no retry, no dispatch.',
    );
    uncertain.cause = error?.id ?? 'error';
    throw uncertain;
  }
  if (rec.type === 'intent') session.opIds.add(rec.opId);
  session.burstRemaining = nextBurstRemaining;
  return Object.freeze({
    appended: true,
    record: handle.record,
    checkpoint: handle.checkpoint,
    fold: handle.fold,
  });
}
