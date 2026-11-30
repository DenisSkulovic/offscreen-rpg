// D06 E1 qualification journal (test-only; no registry linkage, no ordinary app activation).
// Append-only JSONL file created exclusively (0600) inside a fresh 0700 per-run directory. Every record is
// fsynced before append returns; any write failure latches the journal so no later mutation can proceed.
// Records hold safe digests and identities only: never URLs, credentials, kubeconfig contents or raw payloads.
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';

const SECRET_KEY =
  /password|passwd|secret|token|credential|url|kubeconfig(?!Sha)/i;
const SECRET_VALUE = /[a-z][a-z0-9+.-]*:\/\/[^\s/]*@|BEGIN [A-Z ]*PRIVATE KEY/i;
const MAX_STRING = 512;
const MAX_DEPTH = 6;

export class JournalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JournalError';
  }
}

function assertSafe(value, depth = 0, key = '') {
  if (depth > MAX_DEPTH) throw new JournalError('journal field too deep');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new JournalError('journal number invalid');
    return;
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING)
      throw new JournalError('journal string too long');
    if (SECRET_VALUE.test(value))
      throw new JournalError('journal value looks secret');
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 64) throw new JournalError('journal array too long');
    for (const v of value) assertSafe(v, depth + 1, key);
    return;
  }
  if (
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k))
        throw new JournalError('journal key looks secret');
      assertSafe(v, depth + 1, k);
    }
    return;
  }
  throw new JournalError('journal field type invalid');
}

/**
 * Create the journal exclusively. `dir` must be `<checkout>/.offscreen/qualification/<runId>`; the per-run directory
 * is created non-recursively (EEXIST refuses, including a prior run) and the file is opened with `wx`.
 * @param {{ journalPath: string, runId: string, checkout: string, fs?: typeof nodeFs }} p
 */
export function createJournal({ journalPath, runId, checkout, fs = nodeFs }) {
  const dir = path.join(checkout, '.offscreen', 'qualification', runId);
  if (!path.isAbsolute(journalPath) || path.dirname(journalPath) !== dir) {
    throw new JournalError(
      'journal path not under owned checkout run directory',
    );
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { mode: 0o700 }); // throws EEXIST: no adoption/reuse
  const fd = fs.openSync(journalPath, 'wx', 0o600);
  fs.fsyncSync(fd);
  const dfd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(dfd);
  } finally {
    fs.closeSync(dfd);
  }

  let seq = 0;
  let prev = '0'.repeat(64);
  let latched = null;
  let closed = false;

  function append(kind, fields) {
    if (latched) throw new JournalError('journal latched');
    if (closed) throw new JournalError('journal closed');
    try {
      if (typeof kind !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(kind)) {
        throw new JournalError('journal kind invalid');
      }
      assertSafe(fields);
      const record = { seq: seq + 1, kind, fields, prev };
      const line = JSON.stringify(record);
      fs.writeSync(fd, `${line}\n`);
      fs.fsyncSync(fd);
      seq += 1;
      prev = createHash('sha256').update(line).digest('hex');
      return seq;
    } catch (error) {
      // An unsafe or failed write latches: no mutation may follow an unrecorded intent.
      latched = error;
      throw error instanceof JournalError
        ? error
        : new JournalError('journal write failed');
    }
  }

  return {
    path: journalPath,
    /** Record an intent before the mutation it describes; returns its sequence. */
    intent: (kind, fields) => append(`intent.${kind}`, fields),
    /** Record the settled outcome of a prior intent. */
    outcome: (intentSeq, kind, fields) => {
      if (!Number.isInteger(intentSeq) || intentSeq < 1 || intentSeq > seq) {
        throw new JournalError('journal outcome without intent');
      }
      return append(`outcome.${kind}`, { intent: intentSeq, ...fields });
    },
    get latched() {
      return latched !== null;
    },
    get lastHash() {
      return prev;
    },
    close() {
      if (!closed) {
        closed = true;
        fs.closeSync(fd);
      }
    },
  };
}
