import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { isCanonicalUuid } from './dev-agent-worker.mjs';
import {
  DEV_CLUSTER_NAME,
  deriveDevNamespace,
  refusal,
} from './dev-worktree-registry.mjs';

export const D08_API_ENV = 'OFFSCREEN_D08_API_FIXTURE';
export const D08_WEB_ENV = 'OFFSCREEN_D08_WEB_FIXTURE';
export const D08_NAMESPACE_ENV = 'OFFSCREEN_D08_API_NAMESPACE';
export const D08_PORT_ENV = 'OFFSCREEN_D08_API_GAME_PORT';
export const D08_LAUNCH_ANNOTATION = 'offscreen.dev/d08-launch';
export const D08_LAUNCH_ENV = 'OFFSCREEN_DEV_D08_LAUNCH_ID';

export const D08_SELECTION_MAX_BYTES = 4096;

const RESERVED_ENV = Object.freeze([
  D08_API_ENV,
  D08_WEB_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_LAUNCH_ENV,
]);

const SELECTION_KEYS = Object.freeze([
  'version',
  'slotId',
  'alphaAccountId',
  'betaAccountId',
]);
const SLOT_ID = /^dev-[1-9][0-9]*$/;
const STRING_TOKEN =
  /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
const WS = /[ \t\n\r]*/y;
const BARE_TOKEN = /[^ \t\n\r,}]*/y;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const invalid = () =>
  refusal('d08-fixture-selection', 'D08 fixture selection is invalid.');

/**
 * Returns a copy of env without the reserved D08 names; never accepts ambient values.
 *
 * @param {Record<string, string | undefined>} env
 */
export function scrubD08Env(env) {
  const copy = { ...env };
  for (const name of RESERVED_ENV) delete copy[name];
  return copy;
}

/** @param {string} value */
function isWellFormed(value) {
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = value.charCodeAt(i + 1);
      if (!(n >= 0xdc00 && n <= 0xdfff)) return false;
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** @param {unknown} slotId */
export function isD08SlotId(slotId) {
  return typeof slotId === 'string' && SLOT_ID.test(slotId);
}

/** @param {unknown} value */
function validAccountId(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    isWellFormed(value) &&
    Buffer.byteLength(value, 'utf8') <= 128 &&
    !CONTROL.test(value)
  );
}

/**
 * @param {Uint8Array} bytes
 * @param {string} slotId
 */
export function parseD08Selection(bytes, slotId) {
  if (!isD08SlotId(slotId)) throw invalid();
  if (!(bytes instanceof Uint8Array) || bytes.length > D08_SELECTION_MAX_BYTES)
    throw invalid();
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw invalid();
  }
  let pos = 0;
  const skip = () => {
    WS.lastIndex = pos;
    pos = WS.exec(text)[0].length + pos;
  };
  const str = () => {
    STRING_TOKEN.lastIndex = pos;
    const m = STRING_TOKEN.exec(text);
    if (!m) throw invalid();
    pos += m[0].length;
    return JSON.parse(m[0]);
  };
  skip();
  if (text[pos] !== '{') throw invalid();
  pos += 1;
  /** @type {Map<string, unknown>} */
  const fields = new Map();
  skip();
  for (;;) {
    const key = str();
    if (fields.has(key) || !SELECTION_KEYS.includes(key)) throw invalid();
    skip();
    if (text[pos] !== ':') throw invalid();
    pos += 1;
    skip();
    if (key === 'version') {
      BARE_TOKEN.lastIndex = pos;
      const token = BARE_TOKEN.exec(text)[0];
      if (token !== '1') throw invalid();
      pos += token.length;
      fields.set(key, 1);
    } else {
      fields.set(key, str());
    }
    skip();
    if (text[pos] === ',') {
      pos += 1;
      skip();
      continue;
    }
    if (text[pos] === '}') {
      pos += 1;
      break;
    }
    throw invalid();
  }
  skip();
  if (pos !== text.length) throw invalid();
  if (fields.size !== SELECTION_KEYS.length) throw invalid();
  const alpha = fields.get('alphaAccountId');
  const beta = fields.get('betaAccountId');
  if (
    fields.get('slotId') !== slotId ||
    !validAccountId(alpha) ||
    !validAccountId(beta) ||
    alpha === beta
  ) {
    throw invalid();
  }
  return Object.freeze({
    version: 1,
    slotId,
    alphaAccountId: alpha,
    betaAccountId: beta,
  });
}

/**
 * Local nonmutating read of an owner-private regular file.
 *
 * @param {string} path
 * @param {string} slotId
 */
export function readD08SelectionFile(path, slotId) {
  if (!isD08SlotId(slotId)) throw invalid();
  if (
    typeof path !== 'string' ||
    !isAbsolute(path) ||
    resolve(path) !== path ||
    path === sep
  ) {
    throw invalid();
  }
  let fd = null;
  try {
    let current = sep;
    for (const part of path.split(sep).filter(Boolean)) {
      current = join(current, part);
      if (lstatSync(current).isSymbolicLink()) throw invalid();
    }
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = fstatSync(fd);
    if (
      !before.isFile() ||
      before.uid !== process.getuid() ||
      (before.mode & 0o077) !== 0 ||
      before.size > D08_SELECTION_MAX_BYTES
    ) {
      throw invalid();
    }
    const buffer = Buffer.alloc(D08_SELECTION_MAX_BYTES + 1);
    let total = 0;
    while (total < buffer.length) {
      const n = readSync(fd, buffer, total, buffer.length - total, null);
      if (n === 0) break;
      total += n;
    }
    if (total > D08_SELECTION_MAX_BYTES) throw invalid();
    const after = fstatSync(fd);
    if (
      after.ino !== before.ino ||
      after.dev !== before.dev ||
      after.size !== total ||
      after.size !== before.size
    ) {
      throw invalid();
    }
    return parseD08Selection(buffer.subarray(0, total), slotId);
  } catch (error) {
    if (error?.refusal) throw error;
    throw invalid();
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

// ---------------------------------------------------------------------------
// Durable session metadata and frozen handoff (SLOT-CONSTRUCTION S1)
// ---------------------------------------------------------------------------

export const D08_HANDOFF_MAX_BYTES = 4096;

const FIXTURE_KEYS = Object.freeze([
  'version',
  'launchId',
  'namespaceUid',
  'handoffSha256',
  'phase',
  'roles',
]);
const FIXTURE_PHASES = Object.freeze([
  'pending',
  'active',
  'park-incomplete',
  'disabled',
]);
const ROLE_KEYS = Object.freeze(['uid', 'generation']);
const HANDOFF_KEYS = Object.freeze([
  'version',
  'launchId',
  'slotId',
  'namespace',
  'namespaceUid',
  'checkoutPath',
  'gamePort',
  'tiltPort',
  'alphaAccountId',
  'betaAccountId',
]);
const SHA256_HEX = /^[0-9a-f]{64}$/;
const TICKS = /^(0|[1-9][0-9]*)$/;

const badSession = () =>
  refusal('corrupt-session', 'Session d08Fixture metadata is invalid.');
const badHandoff = () =>
  refusal('d08-handoff', 'D08 fixture handoff is invalid.');

/** @param {unknown} v */
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {object} value
 * @param {readonly string[]} keys
 */
const exactKeys = (value, keys) => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length &&
    actual.every((k, i) => k === expected[i])
  );
};

/** @param {unknown} v */
const isPort = (v) =>
  Number.isInteger(v) &&
  /** @type {number} */ (v) >= 1 &&
  /** @type {number} */ (v) <= 65535;

/**
 * Validates the closed optional session `d08Fixture` metadata. Absent -> null.
 * Pure: no filesystem or cluster access; lifecycle owns transitions.
 *
 * @param {Record<string, any> | null | undefined} session
 * @param {{ slotId: string, worktreePath: string | null, cluster?: string, namespace: string, ports: { game: number, tilt: number } } | null} [owner]
 */
export function validateD08SessionFixture(session, owner = null) {
  if (!isObject(session)) throw badSession();
  const value = session.d08Fixture;
  if (value === undefined) return null;
  const s = /** @type {Record<string, any>} */ (session);
  if (!isObject(value) || !exactKeys(value, FIXTURE_KEYS)) throw badSession();
  const v = /** @type {Record<string, any>} */ (value);
  if (
    v.version !== 1 ||
    !isCanonicalUuid(v.launchId) ||
    !isCanonicalUuid(v.namespaceUid) ||
    typeof v.handoffSha256 !== 'string' ||
    !SHA256_HEX.test(v.handoffSha256) ||
    !FIXTURE_PHASES.includes(v.phase) ||
    !isObject(v.roles) ||
    !exactKeys(v.roles, ['api', 'web'])
  ) {
    throw badSession();
  }
  for (const role of [v.roles.api, v.roles.web]) {
    if (
      !isObject(role) ||
      !exactKeys(role, ROLE_KEYS) ||
      !isCanonicalUuid(role.uid) ||
      !Number.isSafeInteger(role.generation) ||
      role.generation < 1
    ) {
      throw badSession();
    }
  }
  if (v.roles.api.uid === v.roles.web.uid) throw badSession();
  // Scope inherited from the exact session and, when supplied, the owner.
  if (
    !isD08SlotId(s.slotId) ||
    s.namespace !== deriveDevNamespace(s.slotId) ||
    typeof s.checkoutPath !== 'string' ||
    !isAbsolute(s.checkoutPath) ||
    !isPort(s.gamePort) ||
    !isPort(s.tiltPort)
  ) {
    throw badSession();
  }
  if (
    owner &&
    (s.slotId !== owner.slotId ||
      s.namespace !== owner.namespace ||
      s.checkoutPath !== owner.worktreePath ||
      s.gamePort !== owner.ports?.game ||
      s.tiltPort !== owner.ports?.tilt ||
      (owner.cluster !== undefined && owner.cluster !== DEV_CLUSTER_NAME))
  ) {
    throw badSession();
  }
  const pending = s.pendingSpawn;
  const hasPending = pending !== undefined;
  const pidKnown =
    Number.isInteger(s.pid) &&
    s.pid > 0 &&
    typeof s.processStartTicks === 'string' &&
    TICKS.test(s.processStartTicks);
  if (hasPending) {
    if (!isObject(pending)) throw badSession();
    if (
      v.phase === 'pending' &&
      pending.kind === 'tilt' &&
      pending.attemptId !== v.launchId
    ) {
      throw badSession();
    }
  }
  if (v.phase === 'pending') {
    // Unpublished pending is authoritative only through its exact Tilt attempt;
    // published pending must carry the current Tilt identity.
    if (!hasPending && !pidKnown) throw badSession();
    if (
      (s.parked === true || s.released === true) &&
      !(hasPending && pending.kind === 'tilt')
    ) {
      throw badSession();
    }
  } else if (v.phase === 'active') {
    if (!pidKnown) throw badSession();
  }
  return Object.freeze({
    version: 1,
    launchId: v.launchId,
    namespaceUid: v.namespaceUid,
    handoffSha256: v.handoffSha256,
    phase: v.phase,
    roles: Object.freeze({
      api: Object.freeze({
        uid: v.roles.api.uid,
        generation: v.roles.api.generation,
      }),
      web: Object.freeze({
        uid: v.roles.web.uid,
        generation: v.roles.web.generation,
      }),
    }),
  });
}

/**
 * @param {string} sessionRoot
 * @param {string} slotId
 * @param {string} launchId
 */
export function d08HandoffPath(sessionRoot, slotId, launchId) {
  if (
    typeof sessionRoot !== 'string' ||
    !isAbsolute(sessionRoot) ||
    !isD08SlotId(slotId) ||
    !isCanonicalUuid(launchId)
  ) {
    throw badHandoff();
  }
  return join(sessionRoot, slotId, `d08-${launchId}.json`);
}

/**
 * Exact ordered compact UTF-8 JSON, no newline.
 *
 * @param {Record<string, any>} handoff
 * @returns {Buffer}
 */
export function encodeD08Handoff(handoff) {
  if (!isObject(handoff) || !exactKeys(handoff, HANDOFF_KEYS))
    throw badHandoff();
  const h = handoff;
  if (
    h.version !== 1 ||
    !isCanonicalUuid(h.launchId) ||
    !isD08SlotId(h.slotId) ||
    h.namespace !== deriveDevNamespace(h.slotId) ||
    !isCanonicalUuid(h.namespaceUid) ||
    typeof h.checkoutPath !== 'string' ||
    !isAbsolute(h.checkoutPath) ||
    resolve(h.checkoutPath) !== h.checkoutPath ||
    !isWellFormed(h.checkoutPath) ||
    !isPort(h.gamePort) ||
    !isPort(h.tiltPort) ||
    !validAccountId(h.alphaAccountId) ||
    !validAccountId(h.betaAccountId) ||
    h.alphaAccountId === h.betaAccountId
  ) {
    throw badHandoff();
  }
  /** @type {Record<string, unknown>} */
  const ordered = {};
  for (const key of HANDOFF_KEYS) ordered[key] = h[key];
  const bytes = Buffer.from(JSON.stringify(ordered), 'utf8');
  if (bytes.length > D08_HANDOFF_MAX_BYTES) throw badHandoff();
  return bytes;
}

/** @param {Buffer} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Walk every component of an absolute path: symlinks refused. Missing
 * components are created owner-private (0700) only when `create`.
 *
 * @param {string} dir
 * @param {boolean} create
 */
function assertPrivateDirectory(dir, create) {
  if (!isAbsolute(dir) || resolve(dir) !== dir) throw badHandoff();
  let current = sep;
  const parts = dir.split(sep).filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    current = join(current, parts[i]);
    let st;
    try {
      st = lstatSync(current);
    } catch (error) {
      if (
        create &&
        /** @type {{ code?: unknown }} */ (error)?.code === 'ENOENT'
      ) {
        mkdirSync(current, { mode: 0o700 });
        st = lstatSync(current);
      } else {
        throw badHandoff();
      }
    }
    if (st.isSymbolicLink() || !st.isDirectory()) throw badHandoff();
    if (
      i === parts.length - 1 &&
      (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)
    ) {
      throw badHandoff();
    }
  }
}

/**
 * Bounded owner-private regular nonsymlink read of the exact handoff file.
 *
 * @param {string} path
 * @returns {Buffer | null} null only for ENOENT
 */
function readPrivateHandoffBytes(path) {
  let fd = null;
  try {
    try {
      if (lstatSync(path).isSymbolicLink()) throw badHandoff();
    } catch (error) {
      if (/** @type {{ code?: unknown }} */ (error)?.code === 'ENOENT')
        return null;
      throw error;
    }
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = fstatSync(fd);
    if (
      !before.isFile() ||
      before.uid !== process.getuid() ||
      (before.mode & 0o077) !== 0 ||
      before.size > D08_HANDOFF_MAX_BYTES
    ) {
      throw badHandoff();
    }
    const buffer = Buffer.alloc(D08_HANDOFF_MAX_BYTES + 1);
    let total = 0;
    while (total < buffer.length) {
      const n = readSync(fd, buffer, total, buffer.length - total, null);
      if (n === 0) break;
      total += n;
    }
    const after = fstatSync(fd);
    if (
      total > D08_HANDOFF_MAX_BYTES ||
      after.ino !== before.ino ||
      after.dev !== before.dev ||
      after.size !== total
    ) {
      throw badHandoff();
    }
    return Buffer.from(buffer.subarray(0, total));
  } catch (error) {
    if (error?.refusal) throw error;
    throw badHandoff();
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/**
 * Durable no-overwrite publication of the frozen handoff: exclusive 0600
 * temp, fsync, hardlink to the derived path, directory fsync, exact readback.
 * Never unlinks a prior authoritative handoff.
 *
 * @param {string} sessionRoot
 * @param {Record<string, any>} handoff
 * @returns {{ path: string, sha256: string }}
 */
export function writeD08Handoff(sessionRoot, handoff) {
  const bytes = encodeD08Handoff(handoff);
  const path = d08HandoffPath(sessionRoot, handoff.slotId, handoff.launchId);
  const dir = join(sessionRoot, handoff.slotId);
  const digest = sha256(bytes);
  /** @type {string | null} */
  let temp = null;
  try {
    assertPrivateDirectory(dir, true);
    temp = join(dir, `.d08-${handoff.launchId}.${randomUUID()}.tmp`);
    const fd = openSync(
      temp,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    try {
      let written = 0;
      while (written < bytes.length) {
        written += writeSync(fd, bytes, written, bytes.length - written);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      linkSync(temp, path);
    } catch (error) {
      if (/** @type {{ code?: unknown }} */ (error)?.code !== 'EEXIST')
        throw error;
      const existing = readPrivateHandoffBytes(path);
      if (!existing || !existing.equals(bytes)) throw badHandoff();
    }
    unlinkSync(temp);
    temp = null;
    const dfd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY);
    try {
      fsyncSync(dfd);
    } finally {
      closeSync(dfd);
    }
    const back = readPrivateHandoffBytes(path);
    if (!back || !back.equals(bytes) || sha256(back) !== digest)
      throw badHandoff();
    return { path, sha256: digest };
  } catch (error) {
    if (temp !== null) {
      try {
        unlinkSync(temp);
      } catch {
        // own temp only; best effort
      }
    }
    if (error?.refusal) throw error;
    throw badHandoff();
  }
}

/**
 * Read and verify the frozen handoff against the current session and owner.
 * Derived path only; orphan files never authorize. Only pending/active read.
 *
 * @param {string} sessionRoot
 * @param {Record<string, any>} session
 * @param {{ slotId: string, worktreePath: string | null, cluster?: string, namespace: string, ports: { game: number, tilt: number }, lease?: { pid: number, startTimeJiffies: number | string } | null } | null} owner
 * @param {string} namespaceUid
 */
export function readD08Handoff(sessionRoot, session, owner, namespaceUid) {
  if (!owner || !isObject(session)) throw badHandoff();
  let fixture;
  try {
    fixture = validateD08SessionFixture(session, owner);
  } catch {
    throw badHandoff();
  }
  if (
    !fixture ||
    (fixture.phase !== 'pending' && fixture.phase !== 'active') ||
    !isCanonicalUuid(namespaceUid) ||
    fixture.namespaceUid !== namespaceUid
  ) {
    throw badHandoff();
  }
  const lease = owner.lease ?? null;
  if (
    lease &&
    session.pid !== null &&
    session.pid !== undefined &&
    (lease.pid !== Number(session.pid) ||
      String(lease.startTimeJiffies) !== String(session.processStartTicks))
  ) {
    throw badHandoff();
  }
  const path = d08HandoffPath(sessionRoot, session.slotId, fixture.launchId);
  assertPrivateDirectory(join(sessionRoot, session.slotId), false);
  const bytes = readPrivateHandoffBytes(path);
  if (!bytes || sha256(bytes) !== fixture.handoffSha256) throw badHandoff();
  let parsed;
  try {
    parsed = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    );
  } catch {
    throw badHandoff();
  }
  if (!encodeD08Handoff(parsed).equals(bytes)) throw badHandoff();
  if (
    parsed.launchId !== fixture.launchId ||
    parsed.slotId !== session.slotId ||
    parsed.slotId !== owner.slotId ||
    parsed.namespace !== session.namespace ||
    parsed.namespace !== owner.namespace ||
    parsed.namespaceUid !== fixture.namespaceUid ||
    parsed.checkoutPath !== session.checkoutPath ||
    parsed.checkoutPath !== owner.worktreePath ||
    parsed.gamePort !== session.gamePort ||
    parsed.gamePort !== owner.ports.game ||
    parsed.tiltPort !== session.tiltPort ||
    parsed.tiltPort !== owner.ports.tilt
  ) {
    throw badHandoff();
  }
  return Object.freeze(parsed);
}
