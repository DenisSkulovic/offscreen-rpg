// DV-E1-03 T03 fixture: independent in-memory ObjectStorage with trace, barriers and fault injection.
// Test-only; never part of the package surface. Invented data only, no provider or network I/O.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { ObjectStorageError } from '@offscreen/object-storage';
import { encodeDelta } from '../../dist/encoding/delta.js';
import { encodeDeltaEnvelope, encodeSnapshot } from '../../dist/encoding/physical.js';
import { DocumentVersioningError } from '../../dist/model.js';

export const sha = (b) => createHash('sha256').update(b).digest('hex');
export const DOC = '123e4567-e89b-42d3-a456-426614174000';
export const DOC2 = '9b2f6c1e-5d4a-4e8b-8c3d-1f2a3b4c5d6e';
export const DOC3 = 'a1b2c3d4-e5f6-4a7b-9c8d-0e1f2a3b4c5d';
export const DOC4 = 'f0e1d2c3-b4a5-4968-8776-655443322110';
export const DOC5 = '0a1b2c3d-4e5f-4061-b273-8495a6b7c8d9';
export const FORMAT = 'offscreen.document-revision.v1';
export const SCHEMA_A = 'example.lore.v1';
export const SCHEMA_B = 'example.lore.v2';
export const MAX_PHYSICAL = 1_114_112;

export const keyOf = (ref) =>
  ref.generation === 1
    ? `document-versioning/v1/${ref.documentId}/genesis.bin`
    : `document-versioning/v1/${ref.documentId}/revisions/${ref.revisionId}.bin`;

const settle = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) await new Promise((r) => setImmediate(r));
};
export { settle };

/** Deferred barrier. Holds every matching call until released; arrivals are indexed in arrival order. */
export class Gate {
  constructor(match) {
    this.match = match;
    this.arrivals = [];
    this.open = false;
    this.waiters = [];
  }
  enter(key) {
    return new Promise((resolve) => {
      this.arrivals.push({ key, resolve, released: false });
      for (const w of this.waiters.filter((x) => this.arrivals.length >= x.n)) w.resolve();
      this.waiters = this.waiters.filter((x) => this.arrivals.length < x.n);
    });
  }
  /** Resolves when at least n calls are parked on this gate. */
  arrived(n = 1) {
    if (this.arrivals.length >= n) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ n, resolve }));
  }
  release(index) {
    const a = this.arrivals[index];
    assert.ok(a, `no arrival ${index}`);
    a.released = true;
    a.resolve();
  }
  releaseAll() {
    this.open = true;
    for (const a of this.arrivals) {
      a.released = true;
      a.resolve();
    }
  }
  get pending() {
    return this.arrivals.filter((a) => !a.released).length;
  }
}

class View {
  constructor(origin, label) {
    this.origin = origin;
    this.label = label;
    this.gates = [];
    this.faults = [];
    this.lie = false; // ignore maxBytes (misbehaving adapter)
  }
  /** Barrier before the atomic insert (put) or before GET completion (get). */
  hold(op, match = () => true) {
    const g = new Gate(typeof match === 'string' ? (k) => k === match : match);
    this.gates.push({ op, g });
    return g;
  }
  /** Fault: {key?, skip?, times?, mode:'before'|'after' (put only), code, cause?}. */
  fail(op, spec) {
    this.faults.push({ op, skip: 0, times: 1, ...spec });
  }
  #fault(op, key) {
    for (const f of this.faults) {
      if (f.op !== op || (f.key !== undefined && f.key !== key) || f.times <= 0) continue;
      if (f.skip > 0) {
        f.skip -= 1;
        continue;
      }
      f.times -= 1;
      return f;
    }
    return null;
  }
  async #barrier(op, key) {
    for (const { op: o, g } of this.gates) {
      if (o === op && !g.open && g.match(key)) await g.enter(key);
    }
  }
  static #error(f) {
    if (f.code === 'raw') return new TypeError(f.cause ?? 'raw transport failure');
    return new ObjectStorageError(f.code, f.cause ? { cause: new Error(f.cause) } : undefined);
  }
  async putIfAbsent(key, bytes, contentType) {
    const copy = Buffer.from(bytes); // copy in, synchronously at call time
    const entry = { op: 'put', via: this.label, key, contentType, maxBytes: null, length: copy.length, sha: sha(copy), result: null };
    this.origin.trace.push(entry);
    await this.#barrier('put', key);
    const fault = this.#fault('put', key);
    if (fault && fault.mode === 'before') {
      entry.result = 'threw-before';
      throw View.#error(fault);
    }
    // Atomic set-if-missing: no await between the check and the insert.
    let result;
    if (this.origin.map.has(key)) result = 'already-exists';
    else {
      this.origin.map.set(key, copy);
      result = 'written';
    }
    entry.result = result;
    if (fault && fault.mode === 'after') {
      entry.result = `${result}+threw-after`;
      throw View.#error(fault);
    }
    return result;
  }
  async get(key, maxBytes) {
    const entry = { op: 'get', via: this.label, key, contentType: null, maxBytes, result: null };
    this.origin.trace.push(entry);
    await this.#barrier('get', key);
    const fault = this.#fault('get', key);
    if (fault) {
      entry.result = `threw-${fault.code}`;
      throw View.#error(fault);
    }
    const stored = this.origin.map.get(key);
    if (stored === undefined) {
      entry.result = 'missing';
      throw new ObjectStorageError('missing');
    }
    if (!this.lie && stored.length > maxBytes) {
      entry.result = 'too-large';
      throw new ObjectStorageError('too-large');
    }
    entry.result = 'ok';
    return new Uint8Array(stored); // copy out
  }
  async exists(key) {
    this.origin.trace.push({ op: 'exists', via: this.label, key });
    throw new Error('exists must never be invoked');
  }
}

export function createMemoryOrigin() {
  const origin = {
    map: new Map(),
    trace: [],
    views: [],
    view(label) {
      const v = new View(origin, label);
      origin.views.push(v);
      return v;
    },
    /** Direct setup write (untraced): pre-existing or injected object. Never overwrites silently. */
    put(key, bytes) {
      assert.ok(!origin.map.has(key), `setup would overwrite ${key}`);
      origin.map.set(key, Buffer.from(bytes));
    },
    /** Test-side tamper: remove an object. */
    remove(key) {
      assert.ok(origin.map.delete(key), `nothing at ${key}`);
    },
    raw(key) {
      const b = origin.map.get(key);
      return b === undefined ? undefined : Buffer.from(b);
    },
    /** Parse the persisted physical header tag (offset 4): 0 snapshot, 1 delta. */
    tag(key) {
      const b = origin.map.get(key);
      assert.ok(b, `no object at ${key}`);
      assert.equal(b.subarray(0, 4).toString('ascii'), 'ODV1');
      return b[4];
    },
    /** Delta anchor (generation, hash hex) parsed straight from the persisted header. */
    anchorOf(key) {
      const b = origin.map.get(key);
      assert.equal(b[4], 1);
      return { generation: Number(b.readBigUInt64BE(13)), revisionId: b.subarray(21, 53).toString('hex') };
    },
    snapshot() {
      return new Map([...origin.map].map(([k, v]) => [k, v.toString('hex')]));
    },
    resetTrace() {
      origin.trace.length = 0;
    },
    ops() {
      return origin.trace.map((t) => `${t.op} ${t.key}`);
    },
    count(op) {
      return origin.trace.filter((t) => t.op === op).length;
    },
    assertNoExists() {
      assert.equal(origin.count('exists'), 0, 'exists was invoked');
      for (const t of origin.trace) assert.ok(t.op === 'get' || t.op === 'put', `unexpected op ${t.op}`);
    },
    assertQuiescent(...gates) {
      for (const g of gates) assert.equal(g.pending, 0, 'barrier left a parked call');
    },
  };
  const def = origin.view('default');
  origin.store = def;
  origin.putIfAbsent = (...a) => def.putIfAbsent(...a);
  origin.get = (...a) => def.get(...a);
  origin.exists = (...a) => def.exists(...a);
  return origin;
}

// ---- Independent logical record builders (hand-authored canonical strings, SHA over those bytes) ----

const parentJson = (p) =>
  p ? `{"documentId":"${p.documentId}","generation":${p.generation},"revisionId":"${p.revisionId}"}` : 'null';

export function mdRecord(doc, generation, parent, body) {
  const text = `{"content":{"body":${JSON.stringify(body)},"kind":"markdown"},"documentId":"${doc}","format":"${FORMAT}","generation":${generation},"parent":${parentJson(parent)}}`;
  const bytes = Buffer.from(text, 'utf8');
  return { bytes, text, ref: { documentId: doc, revisionId: sha(bytes), generation }, content: { kind: 'markdown', body } };
}

/** dataJson is the hand-written canonical JSON text of data; dataValue its parsed value. */
export function jsonRecord(doc, generation, parent, schemaId, dataJson, dataValue) {
  const text = `{"content":{"data":${dataJson},"kind":"json","schemaId":"${schemaId}"},"documentId":"${doc}","format":"${FORMAT}","generation":${generation},"parent":${parentJson(parent)}}`;
  const bytes = Buffer.from(text, 'utf8');
  return {
    bytes,
    text,
    ref: { documentId: doc, revisionId: sha(bytes), generation },
    content: { kind: 'json', schemaId, data: dataValue },
  };
}

/** Deterministic large incremental Markdown body: 32768 hex characters, 8-char edits per version. */
export function largeBody(version) {
  let body = '';
  for (let i = 0; i < 512; i += 1) body += sha(`dv-e1-03:base:${i}`);
  for (let j = 1; j <= version; j += 1) {
    const at = (j * 997) % 32000;
    body = body.slice(0, at) + sha(`dv-e1-03:edit:${j}`).slice(0, 8) + body.slice(at + 8);
  }
  assert.equal(body.length, 32768);
  return body;
}

/** Independent snapshot size baseline: 13-byte header + zlib level 6. */
export const snapshotBaseline = (logicalBytes) => 13 + deflateSync(logicalBytes, { level: 6 }).length;

// ---- Physical builders (compiled physical/delta modules, envelopes constructed independently of the service) ----

export const snapshotObject = (rec) => encodeSnapshot(rec.bytes);

/** Delta envelope for target against anchorRec; claimed anchor reference may be forged for negatives. */
export async function deltaObject(anchorRec, targetRec, claimed = anchorRec.ref) {
  const patch = await encodeDelta(anchorRec.bytes, targetRec.bytes);
  assert.ok(patch !== null, 'fixture delta must be encodable');
  return encodeDeltaEnvelope(targetRec.bytes.length, claimed, patch);
}

/**
 * Hand chain in one document (large Markdown, versions 0..2):
 * g1 snapshot (genesis), g2 snapshot (independent snapshot, parent g1), g3 delta anchored to g1 (parent g2).
 */
export async function installChain(origin, doc = DOC) {
  const g1 = mdRecord(doc, 1, null, largeBody(0));
  const g2 = mdRecord(doc, 2, g1.ref, largeBody(1));
  const g3 = mdRecord(doc, 3, g2.ref, largeBody(2));
  origin.put(keyOf(g1.ref), await snapshotObject(g1));
  origin.put(keyOf(g2.ref), await snapshotObject(g2));
  const d3 = await deltaObject(g1, g3);
  origin.put(keyOf(g3.ref), d3);
  assert.equal(origin.tag(keyOf(g3.ref)), 1);
  assert.equal(origin.anchorOf(keyOf(g3.ref)).revisionId, g1.ref.revisionId);
  return { g1, g2, g3 };
}

// ---- Assertion helpers ----

export const FIXED_MESSAGES = new Set([
  'Document versioning input is invalid.',
  'Document versioning input exceeds a size limit.',
  'Document versioning parent does not match.',
  'Document versioning content is incompatible.',
  'Document versioning revision is missing.',
  'Document versioning identity conflicts with an existing revision.',
  'Document versioning stored data is corrupt.',
  'Document versioning is busy.',
  'Document versioning storage is unavailable.',
]);

/** Awaits a promise that must reject with a sanitized DocumentVersioningError of exactly this code. */
export async function rejectsWith(promise, code) {
  let err;
  let resolved = false;
  try {
    await promise;
    resolved = true;
  } catch (e) {
    err = e;
  }
  assert.equal(resolved, false, `expected rejection ${code}`);
  assert.ok(err instanceof DocumentVersioningError, `non-sanitized error: ${err && err.name}`);
  assert.equal(err.code, code);
  assert.equal(Object.hasOwn(err, 'cause'), false);
  assert.deepEqual(Object.getOwnPropertyNames(err).sort(), ['code', 'message', 'name', 'stack']);
  assert.ok(FIXED_MESSAGES.has(err.message), 'message is not a fixed constant');
  assert.ok(!/SECRET/.test(String(err.stack)), 'cause leaked into stack');
  assert.ok(!String(err.message).includes('document-versioning/v1'), 'path leaked');
  return err;
}
