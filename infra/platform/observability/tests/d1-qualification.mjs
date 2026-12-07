// GRAF-D01-04 lead-only D1 qualification proof: private trial identity and admission (PROOF.md P0).
// Test-only, Node built-ins only. The record is an accidental-target guard, not a security boundary
// against hostile same-UID modification; owner authority is external to it.
//
// Git, engine, role and structure facts arrive through `deps.observations`, this proof's own narrow
// read-only input shape (every projection is exact-key; anything extra refuses):
//   git(root)       -> { head, detached, clean, registered, commonDir }
//   engine(context) -> { daemonId, host, skipTlsVerify, probe }        (+ deps.engineIo)
//   role(root)      -> { project, context, ports: { web, api, postgres, otlp, grafana } }
//   structure(root) -> { db: { composeIds, namedIds, volume, network, healthy },
//                        group: 'absent'|'running'|'stopped', labeledResources, unknownHolder,
//                        appListeners }
//
// observe/sample additionally need injected inputs, read only after admission succeeds:
//   deps.query  -> { auth(root) -> { user, password },
//                    marker(root) -> { requestId, canaries },    (member a only)
//                    request?, sleep? }
//   deps.sample -> { collect(root) -> the exact-key snapshot of `evaluateSample` }
// No password path, marker producer or stats collector is bound here.
// No real observer is bound yet: it depends on actual GRAF-D01-03 source, so the CLI refuses with
// `predecessor-not-bound`. Refusals carry a fixed code only, never an observed value.
import { Buffer } from 'node:buffer';
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL, URLSearchParams } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { TextDecoder } from 'node:util';

import { projectName } from '../../../development/config.mjs';
import { acceptEngine, realIo } from '../../../development/docker-identity.mjs';

export const RECORD_DIR = '.offscreen/qualification/graf-d1';
export const TTL_MS = 2 * 60 * 60 * 1000;
const RECORD_LIMIT = 8 * 1024;
const DB_ID_BYTES = 65;

const PHASES = ['enroll', 'observe', 'sample', 'wire', 'shutdown'];
const MEMBER_PHASES = {
  a: ['observe', 'sample', 'wire', 'shutdown'],
  b: ['observe', 'sample'],
};
const BASE_FLAGS = ['root', 'source', 'context', 'trial', 'phase'];
const ROLE_PORTS = ['web', 'api', 'postgres', 'otlp', 'grafana'];
const RECORD_KEYS = [
  'version',
  'trialId',
  'root',
  'rootDev',
  'rootIno',
  'trialParent',
  'parentDev',
  'parentIno',
  'source',
  'gitCommonDir',
  'project',
  'context',
  'engineId',
  'engineHost',
  'skipTlsVerify',
  'member',
  'ports',
  'createdAt',
  'expiresAt',
  'phases',
];

export class Refusal extends Error {
  constructor(code) {
    super(`refuse ${code}`);
    this.code = code;
  }
}

function need(condition, code) {
  if (!condition) throw new Refusal(code);
}

const isHex = (v, n) =>
  typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v);
const isText = (v) =>
  typeof v === 'string' && v.length <= 4096 && /^[^\0\r\n]+$/.test(v);
const isToken = (v) =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const isPort = (v) => Number.isInteger(v) && v >= 1024 && v <= 65535;
const isBool = (v) => typeof v === 'boolean';

function exactKeys(value, keys, code) {
  need(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    code,
  );
  const own = Object.keys(value);
  need(own.length === keys.length && keys.every((k) => own.includes(k)), code);
}

/** Exact grammar: `--flag value` pairs, each once; `--wire-port` belongs to enroll only. */
export function parseArgs(argv) {
  const values = {};
  need(argv.length % 2 === 0, 'usage');
  for (let i = 0; i < argv.length; i += 2) {
    const match = /^--(root|source|context|trial|phase|wire-port)$/.exec(
      argv[i],
    );
    need(match && !Object.hasOwn(values, match[1]), 'usage');
    values[match[1]] = argv[i + 1];
  }
  need(PHASES.includes(values.phase), 'usage');
  const flags =
    values.phase === 'enroll' ? [...BASE_FLAGS, 'wire-port'] : BASE_FLAGS;
  exactKeys(values, flags, 'usage');
  const { root, source, context, trial, phase } = values;
  need(isText(root) && isAbsolute(root) && resolve(root) === root, 'usage');
  need(isHex(source, 40) && isToken(context) && isHex(trial, 32), 'usage');
  const args = { root, source, context, trial, phase };
  if (phase === 'enroll') {
    const wire = values['wire-port'];
    need(
      /^(0|[1-9][0-9]{3,4})$/.test(wire) &&
        (wire === '0' || isPort(Number(wire))),
      'usage',
    );
    args.wirePort = Number(wire);
  }
  return args;
}

function lstatOrNull(path) {
  try {
    return lstatSync(path, { bigint: true });
  } catch (error) {
    need(error.code === 'ENOENT', 'stat-failed');
    return null;
  }
}

function ownedDirectory(path, mode, code) {
  const stat = lstatOrNull(path);
  need(stat !== null && stat.isDirectory(), code);
  need(stat.uid === BigInt(process.getuid()), code);
  need(mode === undefined || (stat.mode & 0o7777n) === BigInt(mode), code);
  return stat;
}

/** Real, owned a/b root under a private 0700 trial parent. */
function rootIdentity(root) {
  const member = basename(root);
  need(Object.hasOwn(MEMBER_PHASES, member), 'root-layout');
  const trialParent = dirname(root);
  const parent = ownedDirectory(trialParent, 0o700, 'parent-directory');
  const own = ownedDirectory(root, undefined, 'root-directory');
  need(realpathSync(root) === root, 'root-directory');
  return {
    member,
    root,
    rootDev: String(own.dev),
    rootIno: String(own.ino),
    trialParent,
    parentDev: String(parent.dev),
    parentIno: String(parent.ino),
  };
}

/** Descriptor-safe bounded read of an owned 0600 regular file; `null` when absent. */
function readPrivate(path, limit, code) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Refusal(code);
  }
  try {
    const stat = fstatSync(fd);
    need(
      stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1,
      code,
    );
    need((stat.mode & 0o7777) === 0o600, code);
    const buffer = Buffer.alloc(limit + 1);
    let length = 0;
    for (let n = 1; n > 0 && length < buffer.length; length += n) {
      n = readSync(fd, buffer, length, buffer.length - length, null);
    }
    need(length <= limit, code);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(
        buffer.subarray(0, length),
      );
    } catch {
      throw new Refusal(code);
    }
  } finally {
    closeSync(fd);
  }
}

function privateDirectories(root) {
  return ['.offscreen', '.offscreen/qualification', RECORD_DIR].map(
    (relative, index) => ({
      path: join(root, relative),
      mode: index === 0 ? undefined : 0o700,
    }),
  );
}

function checkRecordDirectories(root) {
  for (const { path, mode } of privateDirectories(root)) {
    ownedDirectory(
      path,
      mode,
      lstatOrNull(path) ? 'record-directory' : 'record-absent',
    );
  }
}

/** Nothing of an earlier or partial enrollment may exist under this root. */
function checkUnenrolled(root) {
  for (const { path, mode } of privateDirectories(root)) {
    if (!lstatOrNull(path)) return;
    ownedDirectory(path, mode, 'record-directory');
  }
  need(readdirSync(join(root, RECORD_DIR)).length === 0, 'already-enrolled');
}

function createRecord(root, record) {
  const text = `${JSON.stringify(record)}\n`;
  need(Buffer.byteLength(text) <= RECORD_LIMIT, 'record-invalid');
  for (const { path, mode } of privateDirectories(root)) {
    if (!lstatOrNull(path)) mkdirSync(path, { mode: 0o700 });
    ownedDirectory(path, mode, 'record-directory');
  }
  let fd;
  try {
    fd = openSync(
      join(root, RECORD_DIR, 'trial.json'),
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
  } catch {
    throw new Refusal('already-enrolled');
  }
  try {
    fchmodSync(fd, 0o600);
    writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function checkRecordShape(record) {
  exactKeys(record, RECORD_KEYS, 'record-invalid');
  need(
    record.version === 1 && record.skipTlsVerify === false,
    'record-invalid',
  );
  need(isHex(record.trialId, 32) && isHex(record.source, 40), 'record-invalid');
  for (const key of ['root', 'trialParent', 'gitCommonDir', 'engineHost']) {
    need(isText(record[key]), 'record-invalid');
  }
  for (const key of ['rootDev', 'rootIno', 'parentDev', 'parentIno']) {
    need(
      typeof record[key] === 'string' &&
        /^(0|[1-9][0-9]{0,19})$/.test(record[key]),
      'record-invalid',
    );
  }
  need(isToken(record.project) && isToken(record.context), 'record-invalid');
  need(isToken(record.engineId), 'record-invalid');
  need(Object.hasOwn(MEMBER_PHASES, record.member), 'record-invalid');
  need(
    JSON.stringify(record.phases) ===
      JSON.stringify(MEMBER_PHASES[record.member]),
    'phases',
  );
  exactKeys(record.ports, [...ROLE_PORTS, 'wire'], 'record-ports');
  need(
    ROLE_PORTS.every((k) => isPort(record.ports[k])),
    'record-ports',
  );
  need(
    record.member === 'a' ? isPort(record.ports.wire) : record.ports.wire === 0,
    'record-ports',
  );
  checkDistinctPorts([record.ports]);
  need(
    Number.isSafeInteger(record.createdAt) && record.createdAt >= 0,
    'record-invalid',
  );
  need(record.expiresAt === record.createdAt + TTL_MS, 'record-invalid');
}

function checkDistinctPorts(portSets) {
  const used = portSets
    .flatMap((ports) => Object.values(ports))
    .filter((port) => port !== 0);
  need(new Set(used).size === used.length, 'ports-duplicate');
}

export function readRecord(root) {
  checkRecordDirectories(root);
  const text = readPrivate(
    join(root, RECORD_DIR, 'trial.json'),
    RECORD_LIMIT,
    'record-unsafe',
  );
  need(text !== null, 'record-absent');
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    throw new Refusal('record-invalid');
  }
  // Only the bytes enrollment writes are accepted, which also rejects duplicate JSON keys.
  need(`${JSON.stringify(record)}\n` === text, 'record-invalid');
  checkRecordShape(record);
  return record;
}

/** The lead-recorded DB container ID, or `null` when no db-id file exists. */
export function readDbId(root) {
  checkRecordDirectories(root);
  const text = readPrivate(
    join(root, RECORD_DIR, 'db-id'),
    DB_ID_BYTES,
    'db-id-unsafe',
  );
  if (text === null) return null;
  need(/^[0-9a-f]{64}\n$/.test(text), 'db-id-invalid');
  return text.slice(0, 64);
}

async function observed(observations, name, argument) {
  try {
    return await observations[name](argument);
  } catch {
    throw new Refusal('observation-failed');
  }
}

async function observeGit(deps, root, source) {
  const git = await observed(deps.observations, 'git', root);
  exactKeys(
    git,
    ['head', 'detached', 'clean', 'registered', 'commonDir'],
    'git-projection',
  );
  need(git.head === source, 'git-source');
  need(git.detached === true, 'git-not-detached');
  need(git.clean === true, 'git-dirty');
  need(git.registered === true, 'git-unregistered');
  need(isText(git.commonDir) && isAbsolute(git.commonDir), 'git-projection');
  return git;
}

async function observeEngine(deps, context) {
  const engine = await observed(deps.observations, 'engine', context);
  exactKeys(
    engine,
    ['daemonId', 'host', 'skipTlsVerify', 'probe'],
    'engine-projection',
  );
  need(isToken(engine.daemonId) && isText(engine.host), 'engine-projection');
  need(engine.skipTlsVerify === false, 'engine-tls');
  const { host, skipTlsVerify, probe } = engine;
  const verdict = acceptEngine(
    { context, host, skipTlsVerify, probe },
    deps.engineIo ?? realIo(),
  );
  need(verdict.ok, 'engine-refused');
  return engine;
}

async function observeRole(deps, root, context) {
  const role = await observed(deps.observations, 'role', root);
  exactKeys(role, ['project', 'context', 'ports'], 'role-projection');
  exactKeys(role.ports, ROLE_PORTS, 'role-projection');
  need(
    ROLE_PORTS.every((k) => isPort(role.ports[k])),
    'role-projection',
  );
  need(role.project === projectName(root), 'role-project');
  need(role.context === context, 'role-context');
  checkDistinctPorts([role.ports]);
  return role;
}

async function observeStructure(deps, root) {
  const s = await observed(deps.observations, 'structure', root);
  const code = 'structure-projection';
  exactKeys(
    s,
    ['db', 'group', 'labeledResources', 'unknownHolder', 'appListeners'],
    code,
  );
  exactKeys(
    s.db,
    ['composeIds', 'namedIds', 'volume', 'network', 'healthy'],
    code,
  );
  for (const ids of [s.db.composeIds, s.db.namedIds]) {
    need(Array.isArray(ids) && ids.every((id) => isHex(id, 64)), code);
  }
  need([s.db.volume, s.db.network, s.db.healthy].every(isBool), code);
  need(['absent', 'running', 'stopped'].includes(s.group), code);
  need(
    Number.isSafeInteger(s.labeledResources) && s.labeledResources >= 0,
    code,
  );
  need(isBool(s.unknownHolder) && isBool(s.appListeners), code);
  need(!s.unknownHolder, 'unknown-holder');
  return s;
}

const dbAbsent = (db) =>
  db.composeIds.length === 0 &&
  db.namedIds.length === 0 &&
  !db.volume &&
  !db.network &&
  !db.healthy;

/** Fresh identity of one root: filesystem, Git, role. */
async function observeRoot(deps, args, root) {
  const identity = rootIdentity(root);
  const git = await observeGit(deps, root, args.source);
  const role = await observeRole(deps, root, args.context);
  return { identity, git, role };
}

/** A record must match the invocation and everything freshly observed for its root. */
function checkRecord(record, args, fresh, engine, now) {
  need(record.trialId === args.trial, 'record-trial');
  need(record.source === args.source, 'record-source');
  need(record.context === args.context, 'record-context');
  need(record.createdAt <= now, 'record-future');
  need(now < record.expiresAt, 'record-expired');
  for (const [key, value] of Object.entries(fresh.identity)) {
    need(record[key] === value, 'record-root');
  }
  need(record.gitCommonDir === fresh.git.commonDir, 'record-common-dir');
  need(record.engineId === engine.daemonId, 'record-engine');
  need(record.engineHost === engine.host, 'record-engine');
  need(record.project === fresh.role.project, 'record-project');
  need(
    ROLE_PORTS.every((k) => record.ports[k] === fresh.role.ports[k]),
    'record-ports',
  );
}

function checkPeers(self, peer) {
  need(self.git.commonDir === peer.git.commonDir, 'peer-common-dir');
  need(self.role.project !== peer.role.project, 'peer-project');
  const a = self.identity;
  const b = peer.identity;
  need(a.rootDev !== b.rootDev || a.rootIno !== b.rootIno, 'peer-root');
}

const peerRoot = (root) =>
  join(dirname(root), basename(root) === 'a' ? 'b' : 'a');

/** Lead-only creation of one trial record; A first, then B. Mutates only `<root>/.offscreen`. */
export async function enroll(args, deps) {
  const now = (deps.now ?? Date.now)();
  const self = await observeRoot(deps, args, args.root);
  const { member } = self.identity;
  need(member === 'a' ? args.wirePort !== 0 : args.wirePort === 0, 'wire-port');
  checkUnenrolled(args.root);
  const peer = await observeRoot(deps, args, peerRoot(args.root));
  checkPeers(self, peer);
  const engine = await observeEngine(deps, args.context);
  const ports = { ...self.role.ports, wire: args.wirePort };
  if (member === 'a') {
    checkUnenrolled(peer.identity.root);
    checkDistinctPorts([ports, peer.role.ports]);
  } else {
    const record = readRecord(peer.identity.root);
    checkRecord(record, args, peer, engine, now);
    checkDistinctPorts([ports, record.ports]);
  }
  const structure = await observeStructure(deps, args.root);
  need(
    dbAbsent(structure.db) && structure.group === 'absent',
    'resources-present',
  );
  need(structure.labeledResources === 0, 'resources-present');
  const record = {
    version: 1,
    trialId: args.trial,
    root: self.identity.root,
    rootDev: self.identity.rootDev,
    rootIno: self.identity.rootIno,
    trialParent: self.identity.trialParent,
    parentDev: self.identity.parentDev,
    parentIno: self.identity.parentIno,
    source: args.source,
    gitCommonDir: self.git.commonDir,
    project: self.role.project,
    context: args.context,
    engineId: engine.daemonId,
    engineHost: engine.host,
    skipTlsVerify: false,
    member,
    ports,
    createdAt: now,
    expiresAt: now + TTL_MS,
    phases: MEMBER_PHASES[member],
  };
  checkRecordShape(record);
  createRecord(args.root, record);
  return record;
}

/** Read-only guard for every non-enroll phase. Call again before each later destructive step. */
export async function admit(args, deps) {
  need(args.phase !== 'enroll', 'phase');
  const now = (deps.now ?? Date.now)();
  const record = readRecord(args.root);
  need(record.phases.includes(args.phase), 'phase');
  const peerRecord = readRecord(peerRoot(args.root));
  const self = await observeRoot(deps, args, args.root);
  const peer = await observeRoot(deps, args, peerRoot(args.root));
  checkPeers(self, peer);
  const engine = await observeEngine(deps, args.context);
  checkRecord(record, args, self, engine, now);
  checkRecord(peerRecord, args, peer, engine, now);
  checkDistinctPorts([record.ports, peerRecord.ports]);

  const dbId = readDbId(args.root);
  need(record.member === 'a' ? dbId !== null : dbId === null, 'db-id-presence');
  const structure = await observeStructure(deps, args.root);
  const { db } = structure;
  if (record.member === 'b') {
    need(dbAbsent(db), 'db-unexpected');
  } else {
    need(
      db.composeIds.length === 1 && db.namedIds.length === 1,
      'db-selection',
    );
    need(db.composeIds[0] === dbId && db.namedIds[0] === dbId, 'db-selection');
    need(db.volume && db.network, 'db-selection');
  }
  if (args.phase === 'wire' || args.phase === 'shutdown') {
    need(structure.group === 'stopped', 'group-state');
    need(db.healthy, 'db-unhealthy');
    need(!structure.appListeners, 'app-listeners');
  } else {
    need(structure.group === 'running', 'group-state');
  }
  return { record, peerRecord, dbId, structure };
}

export const REQUEST_TIMEOUT_MS = 2000;
export const READY_TIMEOUT_MS = 30_000;
export const RESPONSE_LIMIT = 256 * 1024;
const READY_INTERVAL_MS = 1000;
const FRESH_SECONDS = 60;
const SERIES_LIMIT = 64;
const PROXY = '/api/datasources/proxy/uid';
const APP_JOBS = ['game-api', 'game-web'];
const STATIC_BODY = 'request completed';
const FORBIDDEN_FIELD =
  /url|path|header|cookie|authori[sz]ation|body|context|error_?name|^code[_.]|source/i;
// Only these may still settle inside the readiness window; every other refusal is final.
const NOT_READY = new Set([
  'http-failed',
  'health-unready',
  'query-unready',
  'metric-absent',
  'metric-stale',
  'scrape-down',
  'heap-absent',
  'marker-absent',
]);

/** One bounded GET to the loopback IPv4 address: no redirect following, agent or ambient proxy. */
export function loopbackRequest({ port, path, auth }) {
  need(isPort(port) && /^\/[\x21-\x7e]*$/.test(path), 'http-target');
  const headers = {};
  if (auth) {
    const pair = Buffer.from(`${auth.user}:${auth.password}`);
    headers.authorization = `Basic ${pair.toString('base64')}`;
  }
  return new Promise((done, fail) => {
    const settle = (error, value) => {
      clearTimeout(timer);
      if (!error) return done(value);
      request.destroy();
      fail(error);
    };
    const request = httpRequest(
      { host: '127.0.0.1', port, path, headers, agent: false },
      (response) => {
        const { statusCode: status } = response;
        if (status >= 300 && status < 400) {
          return settle(new Refusal('http-redirect'));
        }
        const chunks = [];
        let length = 0;
        response.on('data', (chunk) => {
          length += chunk.length;
          if (length > RESPONSE_LIMIT) {
            return settle(new Refusal('http-oversize'));
          }
          chunks.push(chunk);
        });
        response.on('error', () => settle(new Refusal('http-failed')));
        response.on('end', () =>
          settle(null, { status, body: Buffer.concat(chunks).toString() }),
        );
      },
    );
    const timer = setTimeout(
      () => settle(new Refusal('http-failed')),
      REQUEST_TIMEOUT_MS,
    );
    request.on('error', () => settle(new Refusal('http-failed')));
    request.end();
  });
}

/** A refused credential is exactly 401/403; success or anything else proves nothing. */
export function checkAuthRefused(response) {
  need(response.status !== 200, 'auth-accepted');
  need(response.status === 401 || response.status === 403, 'auth-unknown');
}

function successData(response, resultType) {
  need(response.status !== 401 && response.status !== 403, 'auth-failed');
  need(response.status === 200, 'query-unready');
  need(Buffer.byteLength(response.body) <= RESPONSE_LIMIT, 'http-oversize');
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new Refusal('query-invalid');
  }
  need(
    parsed?.status === 'success' &&
      parsed.data?.resultType === resultType &&
      Array.isArray(parsed.data.result) &&
      parsed.data.result.length <= SERIES_LIMIT,
    'query-invalid',
  );
  return parsed.data.result;
}

/** Instant vector as `instance -> number`; an empty map is absence, never zero. */
export function parseVector(response) {
  const series = new Map();
  for (const entry of successData(response, 'vector')) {
    const instance = entry?.metric?.instance ?? '';
    const raw = entry?.value?.[1];
    need(
      isText(raw) && Number.isFinite(Number(raw)) && !series.has(instance),
      'query-invalid',
    );
    series.set(instance, Number(raw));
  }
  return series;
}

/**
 * Per-instance state from a value vector and its `timestamp()` vector:
 * 'zero' and 'value' are fresh observations, 'stale' is never read as zero.
 */
export function classifySeries(values, timestamps, nowSeconds) {
  const states = new Map();
  for (const [instance, sampledAt] of timestamps) {
    const age = nowSeconds - sampledAt;
    need(age > -FRESH_SECONDS, 'query-invalid');
    if (age >= FRESH_SECONDS) {
      states.set(instance, 'stale');
      continue;
    }
    need(values.has(instance), 'query-invalid');
    states.set(instance, values.get(instance) === 0 ? 'zero' : 'value');
  }
  return states;
}

export function checkScrapeUp(series) {
  need(series.size !== 0, 'metric-absent');
  need(series.size === 1, 'query-invalid');
  need([...series.values()][0] === 1, 'scrape-down');
}

function checkCanaries(canaries) {
  need(
    Array.isArray(canaries) &&
      canaries.length > 0 &&
      canaries.every((c) => isText(c) && c.length >= 8),
    'marker-unavailable',
  );
}

const isUuid = (v) =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    v,
  );

/** Safe requestId structured metadata plus the expected static body, with no canary anywhere. */
export function checkLogMarker(response, { requestId, canaries }) {
  need(isUuid(requestId), 'marker-unavailable');
  checkCanaries(canaries);
  need(
    canaries.every((canary) => !response.body.includes(canary)),
    'canary-leak',
  );
  const streams = successData(response, 'streams');
  let found = 0;
  for (const entry of streams) {
    need(
      entry?.stream !== null &&
        typeof entry?.stream === 'object' &&
        Array.isArray(entry.values),
      'query-invalid',
    );
    need(
      Object.keys(entry.stream).every((key) => !FORBIDDEN_FIELD.test(key)),
      'log-field',
    );
    need(entry.stream.requestId === requestId, 'marker-wrong');
    for (const value of entry.values) {
      need(Array.isArray(value) && value.length === 2, 'query-invalid');
      need(value[1] === STATIC_BODY, 'log-body');
      found += 1;
    }
  }
  need(found > 0, 'marker-absent');
}

async function untilReady(now, sleep, attempt) {
  const deadline = now() + READY_TIMEOUT_MS;
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      const retry = error instanceof Refusal && NOT_READY.has(error.code);
      if (!retry || now() + READY_INTERVAL_MS >= deadline) throw error;
      await sleep(READY_INTERVAL_MS);
    }
  }
}

async function injected(source, name, root, code) {
  try {
    const value = await source[name](root);
    need(value !== null && typeof value === 'object', code);
    return value;
  } catch {
    throw new Refusal(code);
  }
}

/** Authenticated Grafana datasource-proxy observation of the validated loopback port. */
async function observe(args, { record }, deps) {
  const { query } = deps;
  const now = deps.now ?? Date.now;
  const sleep = query.sleep ?? delay;
  const send = query.request ?? loopbackRequest;
  const auth = await injected(
    query,
    'auth',
    args.root,
    'credential-unavailable',
  );
  need(isToken(auth.user) && isText(auth.password), 'credential-unavailable');
  const marker =
    record.member === 'a'
      ? await injected(query, 'marker', args.root, 'marker-unavailable')
      : null;
  if (marker) {
    need(isUuid(marker.requestId), 'marker-unavailable');
    checkCanaries(marker.canaries);
  }
  const port = record.ports.grafana;
  const get = async (path, credential) => {
    try {
      return await send({ port, path, auth: credential });
    } catch (error) {
      throw error instanceof Refusal ? error : new Refusal('http-failed');
    }
  };
  const metrics = async (expression) =>
    parseVector(
      await get(
        `${PROXY}/offscreen-metrics/api/v1/query?${new URLSearchParams({ query: expression })}`,
        auth,
      ),
    );

  await untilReady(now, sleep, async () => {
    const health = await get('/api/health');
    let database;
    try {
      database = JSON.parse(health.body).database;
    } catch {
      database = undefined;
    }
    need(health.status === 200 && database === 'ok', 'health-unready');
  });
  const probe = `${PROXY}/offscreen-metrics/api/v1/query?query=up`;
  const wrong = { user: auth.user, password: `${auth.password}-wrong` };
  for (const [path, credential] of [
    [probe],
    [probe, wrong],
    ['/metrics'],
    ['/metrics', { user: 'offscreen-metrics', password: 'wrong' }],
  ]) {
    checkAuthRefused(await get(path, credential));
  }
  await untilReady(now, sleep, async () =>
    checkScrapeUp(await metrics('up{job="grafana"}')),
  );

  let receipt = 'scrape=up auth=refused';
  for (const job of marker ? APP_JOBS : []) {
    const counts = await untilReady(now, sleep, async () => {
      const elu = `nodejs_eventloop_utilization_ratio{job="${job}"}`;
      const heap = `v8js_memory_heap_used_bytes{job="${job}"}`;
      const values = await metrics(elu);
      need(
        [...values.values()].every((v) => v >= 0 && v <= 1),
        'query-invalid',
      );
      const states = classifySeries(
        values,
        await metrics(`timestamp(${elu})`),
        now() / 1000,
      );
      need(states.size > 0, 'metric-absent');
      const fresh = [...states].filter(([, state]) => state !== 'stale');
      need(fresh.length > 0, 'metric-stale');
      const sums = await metrics(
        `sum by (instance) (${heap} and (time() - timestamp(${heap}) < ${FRESH_SECONDS}))`,
      );
      need(
        fresh.every(([instance]) => sums.get(instance) > 0),
        'heap-absent',
      );
      return { fresh: fresh.length, stale: states.size - fresh.length };
    });
    receipt += ` ${job}=fresh:${counts.fresh},stale:${counts.stale}`;
  }
  if (marker) {
    const selector = `{service_name="game-api",deployment_environment_name="development"} | requestId="${marker.requestId}"`;
    await untilReady(now, sleep, async () => {
      const end = BigInt(Math.trunc(now())) * 1_000_000n;
      const params = new URLSearchParams({
        query: selector,
        start: String(end - BigInt(TTL_MS) * 1_000_000n),
        end: String(end),
        limit: '10',
      });
      checkLogMarker(
        await get(
          `${PROXY}/offscreen-logs/loki/api/v1/query_range?${params}`,
          auth,
        ),
        marker,
      );
    });
    receipt += ' marker=found';
  }
  return {
    code: 0,
    out: `ok observe ${record.member} ${receipt}\n`,
    err: '',
  };
}

const MIB = 1024 * 1024;
export const SERVICE_LIMIT_MIB = {
  collector: 512,
  prometheus: 384,
  loki: 384,
  tempo: 512,
  grafana: 512,
};
export const CEILING_BYTES = 2304 * MIB;
export const STEADY_TARGET_BYTES = 1280 * MIB;
export const PREFLIGHT_DISK_BYTES = 5 * 1024 * MIB;
export const FLOOR_DISK_BYTES = 2 * 1024 * MIB;
const STORES = ['prometheus', 'loki', 'tempo', 'grafana'];
const OUTAGE_MEMBERS = ['prometheus', 'loki'];

const isBytes = (v) => Number.isSafeInteger(v) && v >= 0;

function byteMap(value, keys) {
  exactKeys(value, keys, 'sample-projection');
  need(
    keys.every((k) => isBytes(value[k])),
    'sample-projection',
  );
}

/**
 * One G4 snapshot. `expectedStopped` is the single deliberately stopped member of an outage
 * sample; without it every member must be running. `preflight` applies the 5 GiB admission.
 */
export function evaluateSample(
  sample,
  { expectedStopped = null, preflight = false } = {},
) {
  need(
    expectedStopped === null || OUTAGE_MEMBERS.includes(expectedStopped),
    'outage-member',
  );
  exactKeys(
    sample,
    ['containers', 'availableMemoryBytes', 'freeDiskBytes', 'storeBytes'],
    'sample-projection',
  );
  byteMap(sample.availableMemoryBytes, ['wsl', 'engine']);
  byteMap(sample.freeDiskBytes, ['dockerData', 'scratch']);
  byteMap(sample.storeBytes, STORES);
  const services = Object.keys(SERVICE_LIMIT_MIB);
  need(
    Array.isArray(sample.containers) &&
      sample.containers.length === services.length,
    'sample-members',
  );
  const seen = new Set();
  let totalBytes = 0;
  for (const container of sample.containers) {
    exactKeys(
      container,
      ['service', 'id', 'running', 'memoryBytes', 'limitBytes'],
      'sample-projection',
    );
    const { service, id, running, memoryBytes, limitBytes } = container;
    need(services.includes(service) && !seen.has(service), 'sample-members');
    seen.add(service);
    need(
      isHex(id, 64) && isBool(running) && isBytes(memoryBytes),
      'sample-projection',
    );
    need(limitBytes === SERVICE_LIMIT_MIB[service] * MIB, 'memory-limit');
    if (service === expectedStopped) {
      need(!running && memoryBytes === 0, 'outage-not-stopped');
      continue;
    }
    need(running, 'member-stopped');
    need(memoryBytes > 0, 'sample-projection');
    need(memoryBytes <= limitBytes, 'memory-ceiling');
    totalBytes += memoryBytes;
  }
  need(totalBytes <= CEILING_BYTES, 'memory-ceiling');
  const free = Math.min(...Object.values(sample.freeDiskBytes));
  need(free >= FLOOR_DISK_BYTES, 'disk-floor');
  need(!preflight || free >= PREFLIGHT_DISK_BYTES, 'disk-preflight');
  return { totalBytes, freeDiskBytes: free };
}

/** Peak and steady-target verdict over evaluated snapshots the caller selected as one window. */
export function summarizeSamples(evaluated) {
  need(evaluated.length > 0 && evaluated.length <= 1000, 'sample-count');
  const peakBytes = Math.max(...evaluated.map((e) => e.totalBytes));
  return {
    peakBytes,
    steadyTarget: peakBytes <= STEADY_TARGET_BYTES ? 'met' : 'missed',
  };
}

/** A single all-members-running snapshot; outage and time-series cadence are not CLI-reachable. */
async function sample(args, { record }, deps) {
  const snapshot = await injected(
    deps.sample,
    'collect',
    args.root,
    'sample-unavailable',
  );
  const evaluated = evaluateSample(snapshot);
  const { steadyTarget } = summarizeSamples([evaluated]);
  const mib = (bytes) => Math.ceil(bytes / MIB);
  const stores = STORES.map((k) => `${k}:${mib(snapshot.storeBytes[k])}`);
  return {
    code: 0,
    out: `ok sample ${record.member} total-mib=${mib(evaluated.totalBytes)} under-steady-target=${steadyTarget} disk-free-mib=${Math.floor(evaluated.freeDiskBytes / MIB)} store-mib=${stores.join(',')}\n`,
    err: '',
  };
}

// Each executor receives the admission result and runs only when its injected input exists.
// Later slices add wire and shutdown here.
const EXECUTORS = {
  observe: { needs: 'query', execute: observe },
  sample: { needs: 'sample', execute: sample },
};

/** `deps.observations` absent means real execution, which stays closed until 03 is bound. */
export async function run(argv, deps = {}) {
  try {
    const args = parseArgs(argv);
    need(deps.observations, 'predecessor-not-bound');
    if (args.phase === 'enroll') {
      const { member } = await enroll(args, deps);
      return { code: 0, out: `ok enroll ${member}\n`, err: '' };
    }
    const admission = await admit(args, deps);
    const executor = Object.hasOwn(EXECUTORS, args.phase)
      ? EXECUTORS[args.phase]
      : undefined;
    need(executor && deps[executor.needs], 'phase-not-implemented');
    return await executor.execute(args, admission, deps);
  } catch (error) {
    const code = error instanceof Refusal ? error.code : 'internal';
    return { code: code === 'usage' ? 2 : 1, out: '', err: `refuse ${code}\n` };
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const result = await run(process.argv.slice(2));
  process.stdout.write(result.out);
  process.stderr.write(result.err);
  process.exitCode = result.code;
}
