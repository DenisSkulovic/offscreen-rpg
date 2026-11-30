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
 * Intent/settlement folding and `appendCommitted` are API-E1-15 T02 and build
 * on the handle returned here. Nothing here logs record content.
 */

import { createHash, randomUUID } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  API_FOUNDATION_MAX_JOURNAL_BYTES,
  API_FOUNDATION_MAX_JOURNAL_RECORDS,
  validateApiFoundationRecord,
} from '../domain/dev-api-foundation.mjs';
import { environmentSessionRoot } from '../domain/dev-environment-session.mjs';
import {
  isDnsSafeSlotId,
  readApiFoundationRecord,
  refusal,
} from '../domain/dev-worktree-registry.mjs';
import { parseStrictJson } from './dev-agent-proof-session.mjs';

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
  const fold = parseApiJournalBytes(bytes, expectedHeader);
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
