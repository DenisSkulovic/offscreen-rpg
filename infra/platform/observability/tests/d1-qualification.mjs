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
// observe and wire/shutdown additionally need injected inputs, read only after admission succeeds:
//   deps.query  -> { auth(root) -> { user, password },
//                    scrape(record) -> { password },     (selected and peer scrape credentials)
//                    request?, sleep? }
//   deps.wire   -> { driver (see `wireDriver`), image: the installed collector image reference }
// The CLI (`cliDeps`) binds the four observations and `wire` to GRAF-D01-03 source, and `query` to
// the checkout's private credential files; A's request marker is `--request-id`.
// The runner never measures containers: `sample` evaluates the acceptance lead's private
// `samples.json`, and wire/shutdown require the lead's fresh `capacity.json` before any launch.
// Refusals carry a fixed code only, never an observed value.
import { Buffer } from 'node:buffer';
import { execFile, fork, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as netConnect } from 'node:net';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { pathToFileURL, URLSearchParams } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { connect as tlsConnect } from 'node:tls';
import { TextDecoder } from 'node:util';

import { emit, projectName, SENTINEL } from '../../../development/config.mjs';
import {
  acceptEngine,
  realIo,
  sameBindSource,
  verifyBindMounts,
} from '../../../development/docker-identity.mjs';
import {
  inspectGroup,
  SERVICE_SPECS,
} from '../../../development/observability-custody.mjs';
import {
  readMetricsPassword,
  validateObservabilityIdentity,
} from '../../../development/observability-identity.mjs';

export const RECORD_DIR = '.offscreen/qualification/graf-d1';
export const TTL_MS = 2 * 60 * 60 * 1000;
const RECORD_LIMIT = 8 * 1024;
const DB_ID_BYTES = 65;
const OUTAGE_MEMBERS = ['prometheus', 'loki'];
const STOPPED = ['created', 'exited'];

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
const isUuid = (v) =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    v,
  );

function exactKeys(value, keys, code) {
  need(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    code,
  );
  const own = Object.keys(value);
  need(own.length === keys.length && keys.every((k) => own.includes(k)), code);
}

/**
 * Exact grammar: `--flag value` pairs, each once. `--wire-port` belongs to enroll only,
 * `--request-id` is required for A observe, `--worker running` is optional for A observe and
 * `--expected-stopped` is optional for A sample.
 */
export function parseArgs(argv) {
  const values = {};
  need(argv.length % 2 === 0, 'usage');
  for (let i = 0; i < argv.length; i += 2) {
    const match =
      /^--(root|source|context|trial|phase|wire-port|request-id|worker|expected-stopped)$/.exec(
        argv[i],
      );
    need(match && !Object.hasOwn(values, match[1]), 'usage');
    values[match[1]] = argv[i + 1];
  }
  need(PHASES.includes(values.phase), 'usage');
  const memberA = isText(values.root) && basename(values.root) === 'a';
  const flags = [...BASE_FLAGS];
  if (values.phase === 'enroll') flags.push('wire-port');
  if (values.phase === 'observe' && memberA) {
    flags.push('request-id');
    if (Object.hasOwn(values, 'worker')) flags.push('worker');
  }
  if (
    values.phase === 'sample' &&
    memberA &&
    Object.hasOwn(values, 'expected-stopped')
  ) {
    flags.push('expected-stopped');
  }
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
  if (flags.includes('request-id')) {
    need(isUuid(values['request-id']), 'usage');
    args.requestId = values['request-id'];
  }
  if (flags.includes('worker')) {
    need(values.worker === 'running', 'usage');
    args.workerRunning = true;
  }
  if (flags.includes('expected-stopped')) {
    need(OUTAGE_MEMBERS.includes(values['expected-stopped']), 'usage');
    args.expectedStopped = values['expected-stopped'];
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
  } catch (error) {
    if (error instanceof Refusal) throw error;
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

/** `inspectGroup`'s records: the five services in fixed order, each absent or with a full ID. */
function checkMemberRecords(members, code) {
  need(Array.isArray(members) && members.length === SERVICE_SPECS.length, code);
  members.forEach((member, i) => {
    exactKeys(member, ['service', 'id', 'status', 'health'], code);
    const { service, id, status, health } = member;
    need(service === SERVICE_SPECS[i].service, code);
    need(isToken(status) && isToken(health), code);
    need(status === 'absent' ? id === null : isHex(id, 64), code);
  });
  const ids = members.map(({ id }) => id).filter((id) => id !== null);
  need(new Set(ids).size === ids.length, code);
}

/** Every member must be in one of the statuses its phase allows for it. */
function checkGroup(members, allowed) {
  need(
    members.every(({ service, status }) => allowed(service).includes(status)),
    'group-state',
  );
}

async function observeStructure(deps, root) {
  const s = await observed(deps.observations, 'structure', root);
  const code = 'structure-projection';
  exactKeys(
    s,
    ['db', 'members', 'labeledResources', 'unknownHolder', 'appListeners'],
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
  checkMemberRecords(s.members, code);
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
    dbAbsent(structure.db) &&
      structure.members.every(({ status }) => status === 'absent'),
    'resources-present',
  );
  need(structure.labeledResources === 0, 'resources-present');
  need(!structure.appListeners, 'app-listeners');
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
  if (args.phase !== 'wire' && args.phase !== 'shutdown') {
    checkGroup(structure.members, (service) =>
      service === args.expectedStopped ? ['exited'] : ['running'],
    );
    return { at: now, record, peerRecord, dbId, structure };
  }
  checkGroup(structure.members, () => STOPPED);
  need(db.healthy, 'db-unhealthy');
  need(!structure.appListeners, 'app-listeners');
  const peerRootPath = peerRoot(args.root);
  need(readDbId(peerRootPath) === null, 'db-id-presence');
  const peerStructure = await observeStructure(deps, peerRootPath);
  need(dbAbsent(peerStructure.db), 'db-unexpected');
  checkGroup(peerStructure.members, () => STOPPED);
  need(!peerStructure.appListeners, 'app-listeners');
  return { at: now, record, peerRecord, dbId, structure, peerStructure };
}

/** Admits again; every admitted member must still have the same ID and status. */
async function readmit(args, deps, admitted) {
  const identities = ({ structure, peerStructure }) =>
    JSON.stringify(
      [structure, peerStructure].map((s) =>
        s?.members.map(({ id, status }) => [id, status]),
      ),
    );
  const fresh = await admit(args, deps);
  need(identities(fresh) === identities(admitted), 'members-changed');
}

export const COMMAND_TIMEOUT_MS = 30_000;
export const COMMAND_OUTPUT_LIMIT = 256 * 1024;
const POSTGRES_IMAGE = 'postgres:18.7-trixie';
const DESKTOP_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';

// The DEV launcher's host allowlist (scripts/dev.sh): no ambient Docker, Git, TLS or app variable.
const HOST_ENV = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TERM',
  'TMPDIR',
  'PNPM_HOME',
];
const hostEnv = (source) =>
  Object.fromEntries(
    HOST_ENV.filter((key) => source[key]).map((key) => [key, source[key]]),
  );

/**
 * Drop everything outside the allowlist before any effect is bound, so the shared inspect runner,
 * Git, OpenSSL and every Docker read or write resolve the same engine.
 */
export function scrubEnvironment(env = process.env) {
  for (const key of Object.keys(env)) {
    if (!HOST_ENV.includes(key)) delete env[key];
  }
}

/** argv only, no shell. Any failure, timeout or oversized output refuses; it never means "absent". */
export function commandRunner([file, ...args]) {
  const env = hostEnv(process.env);
  return new Promise((done, fail) => {
    execFile(
      file,
      args,
      {
        encoding: 'utf8',
        env,
        timeout: COMMAND_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: COMMAND_OUTPUT_LIMIT,
      },
      (error, stdout) =>
        error ? fail(new Refusal('command-failed')) : done(stdout),
    );
  });
}

const outputLines = (text) => text.split('\n').filter((line) => line !== '');

function oneLine(text) {
  const lines = outputLines(text);
  need(lines.length === 1, 'command-output');
  return lines[0];
}

function containerIds(text) {
  const ids = outputLines(text);
  need(
    ids.every((id) => isHex(id, 64)),
    'command-output',
  );
  return ids;
}

function projection(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Refusal('command-output');
  }
  need(value !== null && typeof value === 'object', 'command-output');
  return value;
}

async function readGit(runner, root) {
  const git = (...args) =>
    runner(['git', '--no-optional-locks', '-C', root, ...args]);
  const head = oneLine(await git('rev-parse', '--verify', 'HEAD'));
  const branch = oneLine(await git('rev-parse', '--abbrev-ref', 'HEAD'));
  const top = oneLine(await git('rev-parse', '--show-toplevel'));
  const commonDir = oneLine(
    await git('rev-parse', '--path-format=absolute', '--git-common-dir'),
  );
  const status = await git('status', '--porcelain=v1', '--untracked-files=all');
  const worktrees = (await git('worktree', 'list', '--porcelain', '-z'))
    .split('\0\0')
    .map((entry) => entry.split('\0'));
  const own = worktrees.filter((entry) => entry[0] === `worktree ${root}`);
  return {
    head,
    detached: branch === 'HEAD',
    clean: status === '',
    registered:
      top === root &&
      own.length === 1 &&
      !own[0].some((field) => field.startsWith('prunable')),
    commonDir,
  };
}

async function readEngine(runner, context) {
  const endpoint = oneLine(
    await runner([
      'docker',
      'context',
      'inspect',
      context,
      '--format',
      '{{.Endpoints.docker.Host}}|{{.Endpoints.docker.SkipTLSVerify}}',
    ]),
  );
  const match = /^([^|]+)\|(true|false)$/.exec(endpoint);
  need(match, 'command-output');
  const [, host, skip] = match;
  // The daemon is contacted only for a local endpoint candidate with TLS verification intact.
  need(/^unix:\/\/\/.+/.test(host) || host === DESKTOP_PIPE, 'engine-refused');
  need(skip === 'false', 'engine-tls');
  const info = async (format) =>
    oneLine(
      await runner([
        'docker',
        '--context',
        context,
        'info',
        '--format',
        format,
      ]),
    );
  return {
    daemonId: await info('{{.ID}}'),
    host,
    skipTlsVerify: false,
    probe: await info('{{.Name}}|{{.OSType}}|{{.OperatingSystem}}'),
  };
}

function checkComposeLabels(labels, root, project, io) {
  const want = {
    'com.docker.compose.project': project,
    'com.docker.compose.service': 'postgres',
    'com.docker.compose.project.working_dir': root,
    'com.docker.compose.project.config_files': `${root}/compose.yaml`,
    'com.docker.compose.container-number': '1',
    'com.docker.compose.oneoff': 'False',
  };
  for (const [key, value] of Object.entries(want)) {
    const got = labels?.[key];
    // Exact, or the UNC spelling of the same path; never the opaque form.
    const unc =
      /\.(working_dir|config_files)$/.test(key) &&
      typeof got === 'string' &&
      got.startsWith('\\\\') &&
      sameBindSource(got, value, io).ok;
    need(got === value || unc, 'db-labels');
  }
}

function checkMounts(mounts, root, project, io) {
  need(Array.isArray(mounts) && mounts.length === 2, 'db-mounts');
  const at = (destination) => {
    const found = mounts.filter((m) => m.Destination === destination);
    need(found.length === 1, 'db-mounts');
    return found[0];
  };
  const data = at('/var/lib/postgresql');
  need(
    data.Type === 'volume' &&
      data.Name === `${project}_pgdata` &&
      data.RW === true,
    'db-mounts',
  );
  const init = at('/docker-entrypoint-initdb.d/10-offscreen-roles.sh');
  need(init.Type === 'bind' && init.RW === false, 'db-mounts');
  need(
    verifyBindMounts(
      [init.Source],
      [`${root}/infra/development/postgres-init.sh`],
      io,
    ).ok,
    'db-mounts',
  );
}

/**
 * The Postgres half of `structure(root)`: everything but `group`. A present resource that fails a P0
 * identity predicate refuses; `healthy` is therefore true only for a fully verified container.
 */
async function readPostgres(runner, io, root, { context, ports }) {
  need(isToken(context), 'role-context');
  need(
    ['web', 'api', 'postgres'].every((k) => isPort(ports?.[k])),
    'role-projection',
  );
  const project = projectName(root);
  const volumeName = `${project}_pgdata`;
  const networkName = `${project}_default`;
  const docker = (...args) => runner(['docker', '--context', context, ...args]);
  const containers = async (...filters) =>
    containerIds(
      await docker(
        'ps',
        '-a',
        '--no-trunc',
        ...filters.flatMap((filter) => ['--filter', filter]),
        '--format',
        '{{.ID}}',
      ),
    );
  const projectLabel = `label=com.docker.compose.project=${project}`;

  const composeIds = await containers(
    projectLabel,
    'label=com.docker.compose.service=postgres',
  );
  const namedIds = containerIds(
    await docker(
      'container',
      'ls',
      '-a',
      '--no-trunc',
      '--filter',
      `name=^/${project}-postgres-1$`,
      '--format',
      '{{.ID}}',
    ),
  );
  need(
    composeIds.length <= 1 &&
      namedIds.length === composeIds.length &&
      namedIds[0] === composeIds[0],
    'db-selection',
  );
  const id = composeIds[0];

  const exists = async (kind, name) =>
    outputLines(await docker(kind, 'ls', '--format', '{{.Name}}')).includes(
      name,
    );
  const volume = await exists('volume', volumeName);
  const network = await exists('network', networkName);
  let labeledResources = (await containers(projectLabel)).length;
  for (const kind of ['volume', 'network']) {
    labeledResources += outputLines(
      await docker(
        kind,
        'ls',
        '--filter',
        projectLabel,
        '--format',
        '{{.Name}}',
      ),
    ).length;
  }

  const checkOwned = (resource, name, kind, role) =>
    need(
      resource.name === name &&
        resource.labels?.['com.docker.compose.project'] === project &&
        resource.labels?.[`com.docker.compose.${kind}`] === role,
      `db-${kind}-labels`,
    );
  const holders = [];
  if (volume) {
    const found = projection(
      await docker(
        'volume',
        'inspect',
        '--format',
        '{"name":{{json .Name}},"labels":{{json .Labels}}}',
        volumeName,
      ),
    );
    checkOwned(found, volumeName, 'volume', 'pgdata');
    holders.push(...(await containers(`volume=${volumeName}`)));
  }
  if (network) {
    const found = projection(
      await docker(
        'network',
        'inspect',
        '--format',
        '{"name":{{json .Name}},"labels":{{json .Labels}},"containers":{{json .Containers}}}',
        networkName,
      ),
    );
    checkOwned(found, networkName, 'network', 'default');
    // Inspect lists live endpoints only; the `ps -a` filter adds stopped containers.
    holders.push(...Object.keys(found.containers ?? {}));
    holders.push(...(await containers(`network=${networkName}`)));
  }

  let healthy = false;
  if (id !== undefined) {
    need(volume && network, 'db-resources');
    const c = projection(
      await docker(
        'container',
        'inspect',
        '--format',
        '{"id":{{json .Id}},"labels":{{json .Config.Labels}},"reference":{{json .Config.Image}},"image":{{json .Image}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}},"status":{{json .State.Status}},"health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}null{{end}}}',
        id,
      ),
    );
    need(c.id === id, 'db-selection');
    checkComposeLabels(c.labels, root, project, io);
    const installed = oneLine(
      await docker('image', 'inspect', '--format', '{{.Id}}', POSTGRES_IMAGE),
    );
    need(c.reference === POSTGRES_IMAGE && c.image === installed, 'db-image');
    const bindings = c.ports?.['5432/tcp'];
    need(
      Object.keys(c.ports ?? {}).length === 1 &&
        bindings?.length === 1 &&
        bindings[0].HostIp === '127.0.0.1' &&
        bindings[0].HostPort === String(ports.postgres),
      'db-port',
    );
    checkMounts(c.mounts, root, project, io);
    const attached = Object.keys(c.networks ?? {});
    need(attached.length === 1 && attached[0] === networkName, 'db-networks');
    healthy = c.status === 'running' && c.health === 'healthy';
  }
  const unknownHolder = holders.some((holder) => holder !== id);

  const listening = outputLines(await runner(['ss', '-H', '-l', '-t', '-n']));
  const listenPorts = listening.map((line) => {
    const match = /:([0-9]+)$/.exec(line.trim().split(/\s+/)[3] ?? '');
    need(match, 'command-output');
    return Number(match[1]);
  });

  return {
    db: {
      composeIds,
      namedIds,
      volume,
      network,
      healthy: healthy && !unknownHolder,
    },
    labeledResources,
    unknownHolder,
    appListeners:
      listenPorts.includes(ports.web) || listenPorts.includes(ports.api),
  };
}

/** Role facts from the validated base and structural observability roles; no credential is read. */
function readRoles(emitRole, root) {
  const base = frameValues(emitRole(root, 'compose'), 'role-projection');
  const group = frameValues(
    emitRole(root, 'observabilityPorts'),
    'role-projection',
  );
  return {
    project: base.COMPOSE_PROJECT_NAME,
    context: base.DOCKER_CONTEXT,
    ports: {
      web: Number(base.WEB_PORT),
      api: Number(base.API_PORT),
      postgres: Number(base.POSTGRES_PORT),
      otlp: Number(group.OTLP_PORT),
      grafana: Number(group.GRAFANA_PORT),
    },
  };
}

/**
 * Real read-only observers. Group custody is `inspectGroup`'s; its members carry the project label,
 * so the Postgres half's `labeledResources` census already counts them.
 */
export function realObservers({
  runner = commandRunner,
  io = realIo(),
  emitRole = emit,
  inspect = inspectGroup,
} = {}) {
  const postgres = (root, role) => readPostgres(runner, io, root, role);
  return {
    git: (root) => readGit(runner, root),
    engine: (context) => readEngine(runner, context),
    postgres,
    role: (root) => readRoles(emitRole, root),
    structure: async (root) => {
      const { context, project, ports } = readRoles(emitRole, root);
      const database = await postgres(root, { context, ports });
      const members = inspect(
        {
          root,
          context,
          project,
          otlpPort: String(ports.otlp),
          grafanaPort: String(ports.grafana),
        },
        { io },
      );
      return { ...database, members };
    },
  };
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
const WORKER_BODY = 'worker starting';
// The retained fields of the marker's `GET` 404 completion record (collector.yaml, loki.yaml). The
// default Loki query response merges indexed labels and structured metadata into `stream`.
const LOG_FIELDS = {
  service_name: (v) => v === 'game-api',
  deployment_environment_name: (v) => v === 'development',
  service_instance_id: isUuid,
  scope_name: (v) => v === '@opentelemetry/instrumentation-pino',
  requestId: isUuid,
  method: (v) => v === 'GET',
  status: (v) => v === '404',
  responseTime: (v) =>
    isText(v) && Number(v) >= 0 && Number(v) <= 24 * 60 * 60 * 1000,
  severity_number: (v) => v === '9',
  severity_text: (v) => v === 'info',
};
// Added by Loki itself, so validated only when present.
const LOKI_FIELDS = {
  detected_level: (v) => v === 'info',
  observed_timestamp: (v) => /^\d+$/.test(v),
};
const GRAFANA_ADMIN_LIMIT = 8 * 1024;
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
  'worker-log-absent',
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

/** The marker's exact retained fields and static body, with no request canary anywhere. */
export function checkLogMarker(response, requestId) {
  need(isUuid(requestId), 'marker-unavailable');
  need(
    REQUEST_CANARIES.every((canary) => !response.body.includes(canary)),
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
    const keys = Object.keys(entry.stream);
    need(
      keys.every(
        (key) =>
          Object.hasOwn(LOG_FIELDS, key) || Object.hasOwn(LOKI_FIELDS, key),
      ),
      'log-field',
    );
    need(entry.stream.requestId === requestId, 'marker-wrong');
    need(
      Object.keys(LOG_FIELDS).every((key) =>
        Object.hasOwn(entry.stream, key),
      ) &&
        keys.every((key) =>
          (LOG_FIELDS[key] ?? LOKI_FIELDS[key])(entry.stream[key]),
        ),
      'log-field',
    );
    for (const value of entry.values) {
      need(Array.isArray(value) && value.length === 2, 'query-invalid');
      need(value[1] === STATIC_BODY, 'log-body');
      found += 1;
    }
  }
  need(found > 0, 'marker-absent');
}

/** The Worker's start record keeps resource, scope and severity only: no custom field at all. */
export function checkWorkerStartLog(response) {
  need(
    REQUEST_CANARIES.every((canary) => !response.body.includes(canary)),
    'canary-leak',
  );
  const fields = {
    service_name: (v) => v === 'game-worker',
    deployment_environment_name: LOG_FIELDS.deployment_environment_name,
    service_instance_id: LOG_FIELDS.service_instance_id,
    scope_name: LOG_FIELDS.scope_name,
    severity_number: LOG_FIELDS.severity_number,
    severity_text: LOG_FIELDS.severity_text,
  };
  let found = 0;
  for (const entry of successData(response, 'streams')) {
    need(
      entry?.stream !== null &&
        typeof entry?.stream === 'object' &&
        Array.isArray(entry.values),
      'query-invalid',
    );
    need(
      Object.keys(fields).every((key) => Object.hasOwn(entry.stream, key)) &&
        Object.entries(entry.stream).every(([key, value]) =>
          (fields[key] ?? LOKI_FIELDS[key])?.(value),
        ),
      'log-field',
    );
    for (const value of entry.values) {
      need(Array.isArray(value) && value.length === 2, 'query-invalid');
      need(value[1] === WORKER_BODY, 'log-body');
      found += 1;
    }
  }
  need(found > 0, 'worker-log-absent');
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

async function injected(source, name, argument, code) {
  try {
    const value = await source[name](argument);
    need(value !== null && typeof value === 'object', code);
    return value;
  } catch {
    throw new Refusal(code);
  }
}

/** The checkout's generated Grafana admin login; exactly two literal lines, kept in memory. */
function readGrafanaAdmin(root) {
  const code = 'credential-unavailable';
  const text = readPrivate(
    join(root, '.env.observability.grafana'),
    GRAFANA_ADMIN_LIMIT,
    code,
  );
  need(text !== null && text.endsWith('\n'), code);
  const lines = text.slice(0, -1).split('\n').sort();
  const password = /^GF_SECURITY_ADMIN_PASSWORD=([A-Za-z0-9_-]{43})$/.exec(
    lines[0],
  );
  need(
    lines.length === 2 &&
      password &&
      lines[1] === 'GF_SECURITY_ADMIN_USER=admin',
    code,
  );
  return { user: 'admin', password: password[1] };
}

/** A recorded checkout's scrape password, only after its observability identity validates. */
function readScrapePassword({ root, project }) {
  validateObservabilityIdentity(root, project);
  return { password: readMetricsPassword(root) };
}

/** Authenticated Grafana datasource-proxy observation of the validated loopback port. */
async function observe(args, admission, deps) {
  const { record, peerRecord } = admission;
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
  // The peer's custody is observed before its credential is read.
  await observeStructure(deps, peerRecord.root);
  const [own, peer] = [
    await injected(query, 'scrape', record, 'credential-unavailable'),
    await injected(query, 'scrape', peerRecord, 'credential-unavailable'),
  ];
  need(isText(own.password) && isText(peer.password), 'credential-unavailable');
  need(own.password !== peer.password, 'credential-shared');
  const requestId = record.member === 'a' ? args.requestId : null;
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
    ['/metrics', { user: 'offscreen-metrics', password: peer.password }],
  ]) {
    checkAuthRefused(await get(path, credential));
  }
  await untilReady(now, sleep, async () =>
    checkScrapeUp(await metrics('up{job="grafana"}')),
  );

  let receipt = 'scrape=up auth=refused';
  const jobs = args.workerRunning ? [...APP_JOBS, 'game-worker'] : APP_JOBS;
  for (const job of requestId ? jobs : []) {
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
  const queryLogs = (query) => {
    const end = BigInt(Math.trunc(now())) * 1_000_000n;
    const params = new URLSearchParams({
      query,
      start: String(end - BigInt(TTL_MS) * 1_000_000n),
      end: String(end),
      limit: '10',
    });
    return get(
      `${PROXY}/offscreen-logs/loki/api/v1/query_range?${params}`,
      auth,
    );
  };
  if (requestId) {
    const selector = `{service_name="game-api",deployment_environment_name="development"} | requestId="${requestId}"`;
    await untilReady(now, sleep, async () =>
      checkLogMarker(await queryLogs(selector), requestId),
    );
    receipt += ' marker=found';
  }
  if (args.workerRunning) {
    const selector = `{service_name="game-worker",deployment_environment_name="development"} |= "${WORKER_BODY}"`;
    await untilReady(now, sleep, async () =>
      checkWorkerStartLog(await queryLogs(selector)),
    );
    receipt += ' worker-log=found';
  }
  await readmit(args, deps, admission);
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
export const RESERVE_MEMORY_BYTES = 1536 * MIB;
const SAMPLES_LIMIT = 256 * 1024;
const CAPACITY_LIMIT = 8 * 1024;
const CAPACITY_FRESH_MS = 120_000;
const SAMPLE_FRESH_MS = 60_000;
const SAMPLE_GAP_MS = 10_000;
const WINDOW_SAMPLES = 61;
const WINDOW_MS = 300_000;
const STEADY_AFTER_MS = 60_000;
const SNAPSHOT_KEYS = [
  'containers',
  'availableMemoryBytes',
  'freeDiskBytes',
  'storeBytes',
];
const STORES = ['prometheus', 'loki', 'tempo', 'grafana'];

const isBytes = (v) => Number.isSafeInteger(v) && v >= 0;

function byteMap(value, keys, code = 'sample-projection') {
  exactKeys(value, keys, code);
  need(
    keys.every((k) => isBytes(value[k])),
    code,
  );
}

/** The lead's private evidence file beside the trial record, bound to this trial and source. */
function readEvidence(args, name, limit, prefix, keys) {
  const path = join(args.root, RECORD_DIR, name);
  const text = readPrivate(path, limit, `${prefix}-file`);
  need(text !== null, `${prefix}-unavailable`);
  const value = parseJson(text, `${prefix}-file`);
  exactKeys(
    value,
    ['version', 'trialId', 'source', ...keys],
    `${prefix}-projection`,
  );
  need(
    value.version === 1 &&
      value.trialId === args.trial &&
      value.source === args.source,
    `${prefix}-identity`,
  );
  return value;
}

/** Lead-observed headroom for the receiver and not-yet-running demand, before any native launch. */
function checkCapacity(args, admission) {
  const capacity = readEvidence(
    args,
    'capacity.json',
    CAPACITY_LIMIT,
    'capacity',
    [
      'capturedAt',
      'availableMemoryBytes',
      'freeDiskBytes',
      'additionalDemandBytes',
    ],
  );
  const { capturedAt, additionalDemandBytes } = capacity;
  byteMap(
    capacity.availableMemoryBytes,
    ['wsl', 'engine'],
    'capacity-projection',
  );
  byteMap(
    capacity.freeDiskBytes,
    ['dockerData', 'scratch'],
    'capacity-projection',
  );
  need(
    isBytes(capturedAt) && isBytes(additionalDemandBytes),
    'capacity-projection',
  );
  const age = admission.at - capturedAt;
  need(age >= 0 && age <= CAPACITY_FRESH_MS, 'capacity-stale');
  // Each pool is required on its own, so one shared pool is never counted twice.
  need(
    Math.min(...Object.values(capacity.availableMemoryBytes)) >=
      SERVICE_LIMIT_MIB.collector * MIB +
        additionalDemandBytes +
        RESERVE_MEMORY_BYTES,
    'capacity-memory',
  );
  need(
    Math.min(...Object.values(capacity.freeDiskBytes)) >= PREFLIGHT_DISK_BYTES,
    'capacity-disk',
  );
}

/** Live WSL memory and scratch disk against the stop floors; an unreadable value refuses. */
function checkHeadroom(run) {
  let seen;
  try {
    seen = run.driver.headroom(run.record.trialParent);
  } catch {
    throw new Refusal('headroom-unknown');
  }
  need(
    isBytes(seen?.availableMemoryBytes) && isBytes(seen.freeDiskBytes),
    'headroom-unknown',
  );
  need(seen.availableMemoryBytes >= RESERVE_MEMORY_BYTES, 'memory-reserve');
  need(seen.freeDiskBytes >= FLOOR_DISK_BYTES, 'disk-floor');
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
  exactKeys(sample, SNAPSHOT_KEYS, 'sample-projection');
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
  need(
    Math.min(...Object.values(sample.availableMemoryBytes)) >=
      RESERVE_MEMORY_BYTES,
    'memory-reserve',
  );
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

/**
 * Evaluates the lead's recorded readings: one startup or outage snapshot, or a full 61-reading
 * window. Readings are never interpolated, and a single snapshot gives no steady verdict.
 */
async function sample(args, admission, deps) {
  const { at, record, structure } = admission;
  const { samples } = readEvidence(
    args,
    'samples.json',
    SAMPLES_LIMIT,
    'sample',
    ['samples'],
  );
  need(
    Array.isArray(samples) &&
      samples.length > 0 &&
      samples.length <= WINDOW_SAMPLES,
    'sample-count',
  );
  const times = [];
  const evaluated = samples.map((entry) => {
    exactKeys(entry, ['atMs', ...SNAPSHOT_KEYS], 'sample-projection');
    const { atMs, ...snapshot } = entry;
    need(isBytes(atMs) && !(atMs <= times.at(-1)), 'sample-timestamps');
    need(atMs <= at, 'sample-future');
    times.push(atMs);
    const result = evaluateSample(snapshot, {
      expectedStopped: args.expectedStopped,
    });
    need(
      snapshot.containers.every(({ service, id }) =>
        structure.members.some((m) => m.service === service && m.id === id),
      ),
      'sample-member-id',
    );
    return result;
  });
  need(at - times.at(-1) <= SAMPLE_FRESH_MS, 'sample-stale');
  const full = samples.length === WINDOW_SAMPLES;
  need(
    samples.length === 1 || (full && !args.expectedStopped),
    'sample-window',
  );
  const gaps = times.slice(1).map((time, i) => time - times[i]);
  const elapsed = times.at(-1) - times[0];
  need(
    gaps.every((gap) => gap <= SAMPLE_GAP_MS),
    'sample-cadence',
  );
  need(!full || elapsed >= WINDOW_MS, 'sample-window');
  await readmit(args, deps, admission);

  const mib = (bytes) => Math.ceil(bytes / MIB);
  const steady = full
    ? summarizeSamples(
        evaluated.filter((_, i) => times[i] - times[0] >= STEADY_AFTER_MS),
      )
    : null;
  const lowest = (field, key) =>
    Math.floor(Math.min(...samples.map((s) => s[field][key])) / MIB);
  const stores = STORES.map(
    (k) => `${k}:${mib(Math.max(...samples.map((s) => s.storeBytes[k])))}`,
  );
  const receipt = [
    `source=lead-recorded readings=${samples.length}`,
    `window=${full ? 'full' : 'snapshot'} elapsed-ms=${elapsed}`,
    `gap-ms=${full ? `${Math.min(...gaps)}-${Math.max(...gaps)}` : '-'}`,
    `peak-mib=${mib(summarizeSamples(evaluated).peakBytes)}`,
    `steady-peak-mib=${steady ? mib(steady.peakBytes) : '-'}`,
    `under-steady-target=${steady?.steadyTarget ?? 'not-measured'}`,
    `available-mib=wsl:${lowest('availableMemoryBytes', 'wsl')},engine:${lowest('availableMemoryBytes', 'engine')}`,
    `disk-free-mib=${Math.floor(Math.min(...evaluated.map((e) => e.freeDiskBytes)) / MIB)}`,
    `store-mib=${stores.join(',')}`,
  ];
  return {
    code: 0,
    out: `ok sample ${record.member} ${receipt.join(' ')}\n`,
    err: '',
  };
}

// G1-W: the frozen wire matrix, pure receiver/app builders, the evidence oracle and the parent-side
// orchestration. Every Docker, process, network and clock effect goes through `deps.wire.driver`.
const wireCase = (id, server, client, trust, ambient, control) =>
  Object.freeze({
    id,
    server,
    clientCa: 'a',
    client,
    trust,
    ambient,
    exports: control === null,
    control,
  });

/** GRAF-D01-04 VERIFICATION.md G1-W table; `control` names the positive a negative depends on. Controls come first. */
export const WIRE_CASES = Object.freeze([
  wireCase('W-A+', 'a', 'a', 'a', null, null),
  wireCase('W-B+', 'b', 'a', 'b', null, null),
  wireCase('W-A-root-', 'a', 'a', 'b', null, 'W-A+'),
  wireCase('W-B-root-', 'b', 'a', 'a', null, 'W-B+'),
  wireCase('W-B-ambient-', 'b', 'a', 'a', 'b', 'W-B+'),
  wireCase('W-client-missing-', 'a', null, 'a', null, 'W-A+'),
  wireCase('W-client-foreign-', 'a', 'b', 'a', null, 'W-A+'),
]);

export const WIRE_FILE_LIMIT = 4 * MIB;
export const METRIC_INTERVAL_MS = 15_000;
const WIRE_LINE_LIMIT = 4096;
const TLS_TARGET = '/etc/offscreen/tls';
const CONFIG_TARGET = '/etc/offscreen/collector.json';
const AMBIENT_ENV =
  /^(OTEL_|DEPLOYMENT_ENVIRONMENT$|NODE_EXTRA_CA_CERTS$|NODE_TLS_|NODE_OPTIONS$|NODE_USE_|SSL_CERT_|GRPC_|(https?|all|no)_proxy$)/i;
const RESOURCE_KEYS = [
  'service.name',
  'service.instance.id',
  'deployment.environment.name',
];

function selectCase(id) {
  const found = WIRE_CASES.find((c) => c.id === id);
  need(found, 'wire-case');
  return found;
}

/** The receiver is configured identically for every case; identity is chosen by the mounts. */
export function receiverConfig() {
  const file = (signal) => ({
    path: `/records/${signal}.json`,
    format: 'json',
    flush_interval: '1s',
  });
  const pipeline = (signal) => ({
    receivers: ['otlp'],
    exporters: [`file/${signal}`],
  });
  return {
    receivers: {
      otlp: {
        protocols: {
          grpc: {
            endpoint: '0.0.0.0:4317',
            tls: {
              cert_file: `${TLS_TARGET}/server.crt`,
              key_file: `${TLS_TARGET}/server.key`,
              client_ca_file: `${TLS_TARGET}/ca.crt`,
            },
          },
        },
      },
    },
    exporters: { 'file/logs': file('logs'), 'file/metrics': file('metrics') },
    service: {
      pipelines: { logs: pipeline('logs'), metrics: pipeline('metrics') },
    },
  };
}

export const receiverConfigText = () => `${JSON.stringify(receiverConfig())}\n`;

function checkWireRoots(roots) {
  for (const member of ['a', 'b']) {
    const root = roots?.[member];
    need(
      isText(root) &&
        isAbsolute(root) &&
        resolve(root) === root &&
        basename(root) === member &&
        !root.includes(','),
      'wire-input',
    );
  }
  need(dirname(roots.a) === dirname(roots.b), 'wire-input');
}

const identityFile = (root, name) =>
  join(root, '.offscreen-dev-runtime', 'observability', name);

/** `docker` argv for the one run-owned receiver of a case. */
export function receiverArgv({
  caseId,
  roots,
  context,
  trial,
  name,
  network,
  image,
  uid,
  gid,
  wirePort,
  configPath,
  recordsDir,
  // How the engine names a file of this WSL filesystem.
  hostPath = (path) => path,
}) {
  const { server, clientCa } = selectCase(caseId);
  checkWireRoots(roots);
  need([context, name, network].every(isToken), 'wire-input');
  need(isHex(trial, 32) && isPort(wirePort), 'wire-input');
  need(/^sha256:[0-9a-f]{64}$/.test(image), 'wire-input');
  need(
    [uid, gid].every((v) => Number.isSafeInteger(v) && v > 0),
    'wire-input',
  );
  const parent = `${dirname(roots.a)}/`;
  for (const path of [configPath, recordsDir]) {
    need(
      isText(path) &&
        resolve(path) === path &&
        path.startsWith(parent) &&
        !path.includes(','),
      'wire-input',
    );
  }
  need(
    configPath !== recordsDir && !configPath.startsWith(`${recordsDir}/`),
    'wire-input',
  );
  const bind = (source, target, readonly = true) => [
    '--mount',
    `type=bind,source=${hostPath(source)},target=${target}${readonly ? ',readonly' : ''}`,
  ];
  return [
    '--context',
    context,
    'run',
    '--detach',
    '--name',
    name,
    '--label',
    `offscreen.grafana.qualification=${trial}`,
    '--network',
    network,
    '--pull',
    'never',
    '--read-only',
    '--memory',
    '512m',
    '--ulimit',
    `fsize=${WIRE_FILE_LIMIT}:${WIRE_FILE_LIMIT}`,
    '--user',
    `${uid}:${gid}`,
    '--publish',
    `127.0.0.1:${wirePort}:4317`,
    ...bind(
      identityFile(roots[server], 'server.crt'),
      `${TLS_TARGET}/server.crt`,
    ),
    ...bind(
      identityFile(roots[server], 'server.key'),
      `${TLS_TARGET}/server.key`,
    ),
    ...bind(identityFile(roots[clientCa], 'ca.crt'), `${TLS_TARGET}/ca.crt`),
    ...bind(configPath, CONFIG_TARGET),
    ...bind(recordsDir, '/records', false),
    image,
    `--config=${CONFIG_TARGET}`,
  ];
}

/** The six-key positive projection, always rooted at A. */
export function positiveProjection(roots, wirePort) {
  checkWireRoots(roots);
  need(isPort(wirePort), 'wire-input');
  return {
    OTEL_SDK_DISABLED: 'false',
    OTEL_EXPORTER_OTLP_ENDPOINT: `https://127.0.0.1:${wirePort}`,
    OTEL_EXPORTER_OTLP_CERTIFICATE: identityFile(roots.a, 'ca.crt'),
    OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE: identityFile(roots.a, 'client.crt'),
    OTEL_EXPORTER_OTLP_CLIENT_KEY: identityFile(roots.a, 'client.key'),
    DEPLOYMENT_ENVIRONMENT: 'development',
  };
}

/** One case's child env over an already clean role env, which must carry no ambient setting. */
export function wireChildEnv(caseId, { roleEnv, roots, wirePort }) {
  const { client, trust, ambient } = selectCase(caseId);
  need(roleEnv !== null && typeof roleEnv === 'object', 'wire-input');
  need(
    Object.keys(roleEnv).every((key) => !AMBIENT_ENV.test(key)),
    'wire-ambient',
  );
  const env = { ...roleEnv, ...positiveProjection(roots, wirePort) };
  env.OTEL_EXPORTER_OTLP_CERTIFICATE = identityFile(roots[trust], 'ca.crt');
  if (client === null) {
    delete env.OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE;
    delete env.OTEL_EXPORTER_OTLP_CLIENT_KEY;
  } else {
    env.OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE = identityFile(
      roots[client],
      'client.crt',
    );
    env.OTEL_EXPORTER_OTLP_CLIENT_KEY = identityFile(
      roots[client],
      'client.key',
    );
  }
  if (ambient !== null) {
    env.NODE_EXTRA_CA_CERTS = identityFile(roots[ambient], 'ca.crt');
  }
  return env;
}

const list = (value) => {
  need(Array.isArray(value), 'wire-invalid');
  return value;
};

function stringAttributes(attributes) {
  const found = new Map();
  for (const entry of list(attributes)) {
    need(isText(entry?.key) && !found.has(entry.key), 'wire-invalid');
    found.set(entry.key, entry.value?.stringValue);
  }
  return found;
}

/** Protobuf JSON writes 64-bit integers as canonical decimal strings; plain numbers are accepted. */
function isInt64(value) {
  if (Number.isSafeInteger(value)) return true;
  if (typeof value !== 'string' || !/^(0|-?[1-9][0-9]{0,18})$/.test(value)) {
    return false;
  }
  return BigInt.asIntN(64, BigInt(value)) === BigInt(value);
}

/** A gauge or sum point carries exactly one finite number; zero is a measurement. */
function hasNumber(point) {
  const { asDouble, asInt } = point ?? {};
  if ((asDouble === undefined) === (asInt === undefined)) return false;
  return asInt === undefined ? Number.isFinite(asDouble) : isInt64(asInt);
}

/** Whether a point witnesses a measurement; a zero-count distribution does not. */
function isObservation(kind, point) {
  if (kind === 'gauge' || kind === 'sum') return hasNumber(point);
  const count = point?.count;
  return typeof count === 'string'
    ? /^[1-9][0-9]{0,19}$/.test(count)
    : Number.isSafeInteger(count) && count > 0;
}

function wireItems(signal, scope) {
  if (signal === 'logs') {
    return list(scope?.logRecords).map((record) => ({
      scope: scope.scope,
      record,
      body: record?.body?.stringValue,
      requestId: stringAttributes(record?.attributes ?? []).get('requestId'),
    }));
  }
  return list(scope?.metrics).map((metric) => {
    const kinds = [
      'gauge',
      'sum',
      'histogram',
      'exponentialHistogram',
      'summary',
    ].filter((kind) => metric?.[kind] !== undefined);
    need(isText(metric?.name) && kinds.length === 1, 'wire-invalid');
    return {
      scope: scope.scope,
      metric,
      kind: kinds[0],
      name: metric.name,
      points: list(metric[kinds[0]]?.dataPoints).filter((point) =>
        isObservation(kinds[0], point),
      ).length,
    };
  });
}

/**
 * Newline-delimited native file-exporter JSON of one signal. Returns one entry per exported
 * resource; empty input is an empty list, which on its own proves nothing.
 */
export function parseWireExport(bytes, signal, canaries) {
  need(signal === 'logs' || signal === 'metrics', 'wire-input');
  checkCanaries(canaries);
  need(Buffer.isBuffer(bytes), 'wire-input');
  need(bytes.length < WIRE_FILE_LIMIT, 'wire-oversize');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Refusal('wire-invalid');
  }
  if (text === '') return [];
  need(text.endsWith('\n'), 'wire-incomplete');
  const lines = text.slice(0, -1).split('\n');
  need(lines.length <= WIRE_LINE_LIMIT, 'wire-oversize');
  const [top, scopes] =
    signal === 'logs'
      ? ['resourceLogs', 'scopeLogs']
      : ['resourceMetrics', 'scopeMetrics'];
  const resources = [];
  for (const line of lines) {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Refusal('wire-invalid');
    }
    // Re-serialized form also catches JSON-escaped canaries.
    const decoded = JSON.stringify(parsed);
    need(
      canaries.every((c) => !line.includes(c) && !decoded.includes(c)),
      'canary-leak',
    );
    exactKeys(parsed, [top], 'wire-invalid');
    need(list(parsed[top]).length > 0, 'wire-invalid');
    for (const entry of parsed[top]) {
      const attributes = stringAttributes(entry?.resource?.attributes);
      need(
        [...attributes.keys()].every((k) => RESOURCE_KEYS.includes(k)),
        'wire-resource-key',
      );
      const service = attributes.get('service.name');
      const instance = attributes.get('service.instance.id');
      need(
        (service === 'game-api' || service === 'game-web') &&
          isUuid(instance) &&
          attributes.get('deployment.environment.name') === 'development',
        'wire-resource',
      );
      resources.push({
        service,
        instance,
        items: list(entry[scopes]).flatMap((s) => wireItems(signal, s)),
      });
    }
  }
  return resources;
}

// The raw source contract of the capture positive, transcribed from dev/collector.yaml's admission
// predicates. Raw SDK records, so scope identity is checked before the Collector would erase it.
const HEAP_SPACES = [
  'v8js.heap.space.name',
  'code_large_object_space code_space large_object_space new_large_object_space new_space old_space read_only_space shared_large_object_space shared_space shared_trusted_large_object_space shared_trusted_space trusted_large_object_space trusted_space map_space',
];
const RESOURCE_TYPES = [
  'v8js.resource.type',
  'PipeWrap PipeServerWrap TCPWrap TCPServerWrap TCPSocketWrap TLSWrap Timeout Immediate TTYWrap SignalWrap FSReqCallback FSReqPromise GetAddrInfoReqWrap GetNameInfoReqWrap ProcessWrap UDPWrap MessagePort Worker FileHandleCloseReq StatWatcher FSEventWrap ShutdownWrap ConnectWrap WriteWrap Zlib HTTPParser HttpClientRequest HttpServerResponse',
];
const family = (unit, kind, dimension, monotonic) => ({
  unit,
  kind,
  dimension,
  monotonic,
});
export const METRIC_FAMILIES = Object.freeze({
  'nodejs.eventloop.time': family(
    's',
    'sum',
    ['nodejs.eventloop.state', 'active idle'],
    true,
  ),
  'nodejs.eventloop.utilization': family('1', 'gauge'),
  'v8js.gc.duration': family('s', 'histogram', [
    'v8js.gc.type',
    'incremental major minor weakcb',
  ]),
  'v8js.memory.heap.space.available_size': family('By', 'gauge', HEAP_SPACES),
  'v8js.memory.heap.space.physical_size': family('By', 'gauge', HEAP_SPACES),
  'v8js.memory.heap.space.size': family('By', 'sum', HEAP_SPACES, false),
  'v8js.memory.heap.used': family('By', 'gauge', HEAP_SPACES),
  'v8js.resource.active': family('{resource}', 'gauge', RESOURCE_TYPES),
});
// The pinned instrumentation also emits these once it has five samples; the Collector drops them.
const DROPPED_FAMILIES =
  /^nodejs\.eventloop\.delay\.(min|max|mean|stddev|p50|p90|p99)$/;
const CUMULATIVE = 2;
const SEVERITIES = { 9: 'info', 13: 'warn', 17: 'error' };
const typed = (check, ...types) => ({ check, types });
const COMPLETION_FIELDS = {
  requestId: typed(isUuid, 'stringValue'),
  method: typed(
    (v) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|OTHER)$/.test(v),
    'stringValue',
  ),
  status: typed((v) => Number(v) >= 100 && Number(v) <= 599, 'intValue'),
  responseTime: typed(
    (v) => Number(v) >= 0 && Number(v) <= 86_400_000,
    'intValue',
    'doubleValue',
  ),
};
/** Optional: a capture sends no other request that has a listed route, and both are GETs. */
const HEALTH_ROUTE = typed(
  (v) => v === '/healthz/live' || v === '/healthz/ready',
  'stringValue',
);

const LOG_BODIES = {
  'request completed': COMPLETION_FIELDS,
  'request failed': COMPLETION_FIELDS,
  'request aborted': COMPLETION_FIELDS,
  // The producer omits requestId when the request never got one; a capture request always has one.
  'request exception': {
    requestId: typed(isUuid, 'stringValue'),
    status: typed((v) => Number(v) >= 500 && Number(v) <= 599, 'intValue'),
    code: typed(
      (v) =>
        /^(internal_error|unavailable|outcome_unknown|content_unavailable|content_busy|default_profile_unavailable)$/.test(
          v,
        ),
      'stringValue',
    ),
  },
  'api listening': {
    port: typed((v) => Number(v) >= 1 && Number(v) <= 65_535, 'intValue'),
  },
  'database connection error outside a request': {},
  'api startup failed': {},
  'nest warning': {},
  'nest error': {},
};

const onlyKeys = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  Object.keys(value).every((key) => keys.includes(key));

/** The attributes are exactly `fields`, each with its declared OTLP value type. */
function checkTyped(attributes = [], fields, code) {
  need(
    Array.isArray(attributes) &&
      attributes.length === Object.keys(fields).length,
    code,
  );
  const seen = new Set();
  for (const entry of attributes) {
    const field = Object.hasOwn(fields, entry?.key) && fields[entry.key];
    need(
      field && !seen.has(entry.key) && onlyKeys(entry, ['key', 'value']),
      code,
    );
    seen.add(entry.key);
    const types = Object.keys(entry.value ?? {});
    need(
      types.length === 1 &&
        field.types.includes(types[0]) &&
        field.check(entry.value[types[0]]),
      code,
    );
  }
}

function checkScope(scope, name, version) {
  need(
    onlyKeys(scope, ['name', 'version']) &&
      scope.name === name &&
      scope.version === version,
    'capture-scope',
  );
}

function checkLogRecord({ scope, record, body }) {
  // An API record made inside a request carries both of its IDs; any other carries neither.
  const traced =
    /^[0-9a-f]{32}$/.test(record.traceId) &&
    /^[0-9a-f]{16}$/.test(record.spanId);
  checkScope(scope, '@opentelemetry/instrumentation-pino', '0.69.0');
  need(
    onlyKeys(record, [
      'timeUnixNano',
      'observedTimeUnixNano',
      'severityNumber',
      'severityText',
      'body',
      'attributes',
      'droppedAttributesCount',
      'flags',
      'traceId',
      'spanId',
      'eventName',
    ]) &&
      (traced
        ? (record.flags ?? 0) <= 1
        : !record.traceId && !record.spanId && !record.flags) &&
      !record.eventName &&
      !record.droppedAttributesCount,
    'capture-log-record',
  );
  need(
    onlyKeys(record.body, ['stringValue']) && Object.hasOwn(LOG_BODIES, body),
    'capture-log-body',
  );
  need(
    Object.hasOwn(SEVERITIES, record.severityNumber) &&
      record.severityText === SEVERITIES[record.severityNumber],
    'capture-log-severity',
  );
  checkTyped(
    record.attributes,
    {
      service: typed((v) => v === 'game-api', 'stringValue'),
      ...LOG_BODIES[body],
      ...(LOG_BODIES[body] === COMPLETION_FIELDS &&
        record.attributes?.some((a) => a.key === 'route') && {
          route: HEALTH_ROUTE,
        }),
    },
    'capture-log-field',
  );
}

/** The API's own request duration, whose scope has a name and no version. */
function checkRequestDuration({ metric, kind, name }) {
  need(
    name === 'http.server.request.duration' &&
      kind === 'histogram' &&
      metric.unit === 's' &&
      metric.histogram.aggregationTemporality === CUMULATIVE,
    'capture-metric-type',
  );
  for (const point of metric.histogram.dataPoints) {
    const status = point.attributes?.some(
      (a) => a.key === 'http.response.status_code',
    );
    const route = point.attributes?.some((a) => a.key === 'http.route');
    checkTyped(
      point.attributes,
      {
        'http.request.method': typed(
          (v) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|_OTHER)$/.test(v),
          'stringValue',
        ),
        'offscreen.http.outcome': typed(
          (v) => v === 'aborted' || (v === 'completed' && status),
          'stringValue',
        ),
        ...(status && {
          'http.response.status_code': typed(
            (v) => Number(v) >= 100 && Number(v) <= 599,
            'intValue',
          ),
        }),
        ...(route && { 'http.route': HEALTH_ROUTE }),
      },
      'capture-metric-attributes',
    );
  }
}

function checkMetric(item) {
  const { scope, metric, kind, name } = item;
  if (scope?.name === 'offscreen.http') {
    checkRequestDuration(item);
    return;
  }
  checkScope(scope, '@opentelemetry/instrumentation-runtime-node', '0.36.0');
  const dropped = DROPPED_FAMILIES.test(name);
  need(
    dropped || Object.hasOwn(METRIC_FAMILIES, name),
    'capture-metric-family',
  );
  const expected = dropped ? family('s', 'gauge') : METRIC_FAMILIES[name];
  need(
    onlyKeys(metric, ['name', 'description', 'unit', 'metadata', kind]) &&
      !metric.metadata?.length &&
      kind === expected.kind &&
      metric.unit === expected.unit,
    'capture-metric-type',
  );
  const data = metric[kind];
  need(
    onlyKeys(data, ['dataPoints', 'aggregationTemporality', 'isMonotonic']) &&
      (kind === 'gauge'
        ? data.aggregationTemporality === undefined
        : data.aggregationTemporality === CUMULATIVE) &&
      (kind === 'sum'
        ? (data.isMonotonic ?? false) === expected.monotonic
        : data.isMonotonic === undefined),
    'capture-metric-type',
  );
  const [key, values] = expected.dimension ?? [];
  const fields = key
    ? { [key]: typed((v) => values.split(' ').includes(v), 'stringValue') }
    : {};
  for (const point of data.dataPoints) {
    need(
      onlyKeys(point, [
        'attributes',
        'startTimeUnixNano',
        'timeUnixNano',
        'asDouble',
        'asInt',
        'count',
        'sum',
        'bucketCounts',
        'explicitBounds',
        'min',
        'max',
        'flags',
        'exemplars',
      ]) && !point.exemplars?.length,
      'capture-metric-point',
    );
    checkTyped(point.attributes, fields, 'capture-metric-attributes');
    need(kind === 'histogram' || hasNumber(point), 'capture-metric-value');
  }
}

/**
 * The capture positive's field, type and instrument contract over parsed API+Web exports. Every
 * record must conform; each process must show ELU and heap, and the eight families must all occur.
 */
export function checkCaptureContract(logs, metrics) {
  for (const resource of logs) {
    need(resource.service === 'game-api', 'capture-log-service');
    resource.items.forEach(checkLogRecord);
  }
  const seen = new Map();
  const families = new Set();
  for (const { service, instance, items } of metrics) {
    need(
      service === 'game-api' ||
        items.every((item) => item.scope?.name !== 'offscreen.http'),
      'capture-scope',
    );
    items.forEach(checkMetric);
    const id = `${service} ${instance}`;
    if (!seen.has(id)) seen.set(id, new Set());
    for (const { name, points } of items) {
      if (points === 0) continue;
      seen.get(id).add(name);
      families.add(name);
    }
  }
  for (const service of ['game-api', 'game-web']) {
    need(
      [...seen].some(
        ([id, names]) =>
          id.startsWith(`${service} `) &&
          names.has('nodejs.eventloop.utilization') &&
          names.has('v8js.memory.heap.used'),
      ),
      'capture-runtime-absent',
    );
  }
  need(
    Object.keys(METRIC_FAMILIES).every((name) => families.has(name)),
    'capture-family-absent',
  );
  const instances = (service) =>
    metrics.filter((r) => r.service === service).map((r) => r.instance);
  const api = instances('game-api');
  need(
    instances('game-web').every((i) => !api.includes(i)),
    'capture-instance',
  );
}

const ATTEMPT_KEYS = [
  'case',
  'attemptId',
  'source',
  'image',
  'endpoint',
  'configSha256',
  'mounted',
  'handshake',
  'app',
  'process',
  'healthy',
  'completedRequestId',
  'observedMs',
  'appSettled',
  'receiverSettled',
  'logs',
  'metrics',
];

function checkWireExpected(expected) {
  const { identities, image, source, wirePort, canaries } = expected;
  const hashes = ['a', 'b'].flatMap((m) =>
    ['serverCert', 'ca', 'clientCert'].map((k) => identities?.[m]?.[k]),
  );
  need(
    hashes.every((h) => isHex(h, 64)) && new Set(hashes).size === 6,
    'wire-identity',
  );
  need(
    /^sha256:[0-9a-f]{64}$/.test(image) &&
      isHex(source, 40) &&
      isPort(wirePort),
    'wire-input',
  );
  checkCanaries(canaries);
}

/** One attempt against its matrix row; throws the first unmet predicate. */
function checkAttempt(attempt, row, expected, seen) {
  exactKeys(attempt, ATTEMPT_KEYS, 'wire-evidence');
  const { identities, image, source, wirePort, canaries } = expected;
  const { mounted, handshake, app, process: child } = attempt;
  exactKeys(mounted, ['serverCert', 'clientCa'], 'wire-evidence');
  exactKeys(handshake, ['ok', 'trustCa', 'clientCert'], 'wire-evidence');
  exactKeys(app, ['clientCert', 'trustCa', 'ambientCa'], 'wire-evidence');
  exactKeys(child, ['pid', 'startTicks'], 'wire-evidence');
  const configSha256 = createHash('sha256')
    .update(receiverConfigText())
    .digest('hex');
  need(
    attempt.source === source &&
      attempt.image === image &&
      attempt.endpoint === `https://127.0.0.1:${wirePort}` &&
      attempt.configSha256 === configSha256,
    'wire-mismatch',
  );
  need(
    mounted.serverCert === identities[row.server].serverCert &&
      mounted.clientCa === identities[row.clientCa].ca,
    'wire-mismatch',
  );
  need(
    app.clientCert ===
      (row.client === null ? null : identities[row.client].clientCert) &&
      app.trustCa === identities[row.trust].ca,
    'wire-mismatch',
  );
  need(
    app.ambientCa ===
      (row.ambient === null ? null : identities[row.ambient].ca),
    'wire-ambient',
  );
  // Receiver reachability is proven independently of the app's own (possibly negative) settings.
  need(
    handshake.ok === true &&
      handshake.trustCa === identities[row.server].ca &&
      handshake.clientCert === identities.a.clientCert,
    'wire-unobservable',
  );
  need(
    Number.isSafeInteger(child.pid) &&
      child.pid > 1 &&
      typeof child.startTicks === 'string' &&
      /^[0-9]{1,20}$/.test(child.startTicks) &&
      isToken(attempt.attemptId),
    'wire-evidence',
  );
  const keys = [
    `attempt:${attempt.attemptId}`,
    `process:${child.pid}:${child.startTicks}`,
  ];
  need(
    keys.every((k) => !seen.has(k)),
    'wire-reused',
  );
  for (const key of keys) seen.add(key);
  need(attempt.healthy === true, 'wire-unhealthy');
  need(isUuid(attempt.completedRequestId), 'wire-no-completion');
  need(
    Number.isSafeInteger(attempt.observedMs) &&
      attempt.observedMs >= METRIC_INTERVAL_MS,
    'wire-short',
  );
  need(
    attempt.appSettled === true && attempt.receiverSettled === true,
    'wire-unsettled',
  );
  const logs = parseWireExport(attempt.logs, 'logs', canaries);
  const metrics = parseWireExport(attempt.metrics, 'metrics', canaries);
  if (!row.exports) {
    need(logs.length === 0 && metrics.length === 0, 'wire-unexpected-export');
    return;
  }
  const match = logs.find(
    (resource) =>
      resource.service === 'game-api' &&
      resource.items.some(
        (item) =>
          item.body === STATIC_BODY &&
          item.requestId === attempt.completedRequestId,
      ),
  );
  need(match, 'wire-log-absent');
  need(
    metrics.some(
      (resource) =>
        resource.service === 'game-api' &&
        resource.instance === match.instance &&
        resource.items.some((item) => item.points > 0),
    ),
    'wire-metric-absent',
  );
}

/**
 * Verdicts for the seven cases, in matrix order. `attempts` are in execution order; a negative is
 * BLOCKED unless its control already passed, and an absent case is BLOCKED, never PASS.
 */
export function evaluateWireMatrix(attempts, expected) {
  checkWireExpected(expected);
  need(
    Array.isArray(attempts) && attempts.length <= WIRE_CASES.length,
    'wire-case',
  );
  const verdicts = new Map();
  const seen = new Set();
  for (const attempt of attempts) {
    const row = selectCase(attempt?.case);
    need(!verdicts.has(row.id), 'wire-case');
    if (row.control && verdicts.get(row.control)?.verdict !== 'PASS') {
      verdicts.set(row.id, { verdict: 'BLOCKED', code: 'wire-control' });
      continue;
    }
    try {
      checkAttempt(attempt, row, expected, seen);
      verdicts.set(row.id, { verdict: 'PASS', code: null });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      verdicts.set(row.id, { verdict: 'FAIL', code: error.code });
    }
  }
  const cases = WIRE_CASES.map(({ id }) => ({
    case: id,
    ...(verdicts.get(id) ?? { verdict: 'BLOCKED', code: 'wire-absent' }),
  }));
  return { pass: cases.every((c) => c.verdict === 'PASS'), cases };
}

// G1-W orchestration.
export const WIRE_DEADLINES_MS = Object.freeze({
  cli: 30_000,
  handshake: 10_000,
  apiReady: 30_000,
  webReady: 60_000,
  witness: 5000,
  observe: 35_000,
  apiStop: 15_000,
  webStop: 30_000,
  receiverStop: 20_000,
  kill: 5000,
  request: 5000,
});
const POLL_MS = 1000;
// The Web role's own API trust (host-identity `derivedEnv`), kept unchanged for the Web child.
const WEB_TRUST_KEYS = ['NODE_OPTIONS', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];
const SECRET_KEY = /SECRET|PASSWORD|TOKEN|DATABASE_URL|_KEY$/;
const REQUEST_CANARIES = [
  'synthetic-secret',
  'synthetic-cookie-canary',
  'synthetic-header-canary',
  'synthetic-body-canary',
];
const FIXTURE_CLIENT = 'graf-d1-fixture-client';
const FIXTURE_SECRET = 'graf-d1-fixture-secret';
const WIRE_LABEL = 'offscreen.grafana.qualification';
const INSPECT_FORMAT = `{"id":{{json .Id}},"image":{{json .Image}},"user":{{json .Config.User}},"label":{{json (index .Config.Labels "${WIRE_LABEL}")}},"running":{{json .State.Running}},"readonly":{{json .HostConfig.ReadonlyRootfs}},"memory":{{json .HostConfig.Memory}},"ulimits":{{json .HostConfig.Ulimits}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}}}`;
const NETWORK_FORMAT = `{"id":{{json .Id}},"label":{{json (index .Labels "${WIRE_LABEL}")}}}`;

const parseJson = (text, code) => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Refusal(code);
  }
};

/**
 * After a parent signal or under resource pressure no further primary step starts; cleanup never
 * calls this.
 */
function checkpoint(run) {
  need(!run.interrupted, 'interrupted');
  try {
    checkHeadroom(run);
  } catch (error) {
    run.pressured = true;
    throw error;
  }
}

/**
 * Own SIGINT/SIGTERM for the phase, so a signal ends the primary work and the ordinary bounded
 * cleanup still runs. `on`, not `once`: a repeated signal must not kill the parent mid-cleanup.
 */
async function interruptible(run, body) {
  const signals = run.driver.signals ?? process;
  const interrupt = () => {
    run.interrupted = true;
  };
  const names = ['SIGINT', 'SIGTERM'];
  for (const name of names) signals.on(name, interrupt);
  try {
    return await body();
  } finally {
    for (const name of names) signals.removeListener(name, interrupt);
  }
}

/** Poll `check` until truthy or the driver clock passes the deadline. */
async function poll(driver, limitMs, check, intervalMs = POLL_MS) {
  const deadline = driver.now() + limitMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (driver.now() >= deadline) return null;
    await driver.sleep(intervalMs);
  }
}

const MUTATIONS = /^(run|network (create|rm)|container (stop|rm)) /;

/** A bounded CLI call on the admitted context; an unknown or failed outcome refuses. */
async function docker(run, argv, code, timeoutMs = WIRE_DEADLINES_MS.cli) {
  if (MUTATIONS.test(`${argv.join(' ')} `)) {
    const engine = await observeEngine(run.deps, run.args.context);
    need(
      engine.daemonId === run.record.engineId &&
        engine.host === run.record.engineHost,
      'record-engine',
    );
  }
  const result = await run.driver.docker(
    ['--context', run.args.context, ...argv],
    { timeoutMs },
  );
  need(result?.code === 0, code);
  return result.stdout.trim();
}

function fileHash(path) {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    throw new Refusal('wire-identity');
  }
}

/** Bounded descriptor-safe read of one receiver output; absent means nothing was exported. */
function readRecords(path) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    need(error.code === 'ENOENT', 'wire-records');
    return Buffer.alloc(0);
  }
  try {
    const stat = fstatSync(fd);
    need(
      stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1,
      'wire-records',
    );
    need(stat.size < WIRE_FILE_LIMIT, 'wire-oversize');
    const buffer = Buffer.alloc(WIRE_FILE_LIMIT);
    let length = 0;
    for (let n = 1; n > 0 && length < buffer.length; length += n) {
      n = readSync(fd, buffer, length, buffer.length - length, null);
    }
    need(length < WIRE_FILE_LIMIT, 'wire-oversize');
    return Buffer.from(buffer.subarray(0, length));
  } finally {
    closeSync(fd);
  }
}

function createReceiverFiles(trialParent, name) {
  const directory = join(trialParent, name);
  const recordsDir = join(directory, 'records');
  const configPath = join(directory, 'collector.json');
  for (const path of [directory, recordsDir]) {
    mkdirSync(path, { mode: 0o700 });
    ownedDirectory(path, 0o700, 'wire-directory');
  }
  writeFileSync(configPath, receiverConfigText(), { flag: 'wx', mode: 0o600 });
  return { directory, recordsDir, configPath };
}

/**
 * A file source must be the intended canonical regular file, matched by the shared verifier. The
 * writable records directory accepts only its exact or UNC spelling: the opaque form is file-only.
 */
function sameMountSource(reported, intended, directory, io) {
  if (directory) {
    return (
      reported === intended ||
      (typeof reported === 'string' &&
        reported.startsWith('\\\\') &&
        sameBindSource(reported, intended, io).ok)
    );
  }
  const entry = lstatOrNull(intended);
  return (
    entry !== null &&
    entry.isFile() &&
    realpathSync(intended) === intended &&
    verifyBindMounts([reported], [intended], io).ok
  );
}

/** The running receiver must be exactly what was asked for before any application starts. */
function checkReceiver(seen, input, io) {
  const {
    id,
    image,
    uid,
    gid,
    trial,
    network,
    wirePort,
    caseId,
    roots,
    configPath,
    recordsDir,
  } = input;
  const code = 'wire-inspect';
  need(
    seen?.id === id &&
      seen.image === image &&
      seen.user === `${uid}:${gid}` &&
      seen.label === trial &&
      seen.running === true &&
      seen.readonly === true &&
      seen.memory === 512 * MIB,
    code,
  );
  const [limit, ...extra] = seen.ulimits ?? [];
  need(
    extra.length === 0 &&
      limit?.Name === 'fsize' &&
      limit.Soft === WIRE_FILE_LIMIT &&
      limit.Hard === WIRE_FILE_LIMIT,
    code,
  );
  need(
    JSON.stringify(seen.ports) ===
      JSON.stringify({
        '4317/tcp': [{ HostIp: '127.0.0.1', HostPort: String(wirePort) }],
      }),
    code,
  );
  need(
    JSON.stringify(Object.keys(seen.networks ?? {})) === `["${network}"]`,
    code,
  );
  const { server, clientCa } = selectCase(caseId);
  const wanted = new Map([
    [
      `${TLS_TARGET}/server.crt`,
      [identityFile(roots[server], 'server.crt'), false],
    ],
    [
      `${TLS_TARGET}/server.key`,
      [identityFile(roots[server], 'server.key'), false],
    ],
    [`${TLS_TARGET}/ca.crt`, [identityFile(roots[clientCa], 'ca.crt'), false]],
    [CONFIG_TARGET, [configPath, false]],
    ['/records', [recordsDir, true]],
  ]);
  need(Array.isArray(seen.mounts) && seen.mounts.length === wanted.size, code);
  for (const mount of seen.mounts) {
    const expected = wanted.get(mount?.Destination);
    need(
      expected &&
        mount.Type === 'bind' &&
        mount.RW === expected[1] &&
        sameMountSource(mount.Source, expected[0], expected[1], io),
      code,
    );
    wanted.delete(mount.Destination);
  }
}

async function inspectOwned(run, kind, id, format) {
  const seen = parseJson(
    await docker(
      run,
      [kind, 'inspect', '--format', format, id],
      'wire-inspect-failed',
    ),
    'wire-inspect-failed',
  );
  need(seen?.id === id && seen.label === run.args.trial, 'wire-id-mismatch');
  return seen;
}

/** Stop the exact container; its identity is verified first. */
async function stopReceiver(run, receiver) {
  await inspectOwned(run, 'container', receiver.id, INSPECT_FORMAT);
  await docker(
    run,
    ['container', 'stop', '-t', '15', receiver.id],
    'wire-stop',
    WIRE_DEADLINES_MS.receiverStop,
  );
  const seen = await inspectOwned(
    run,
    'container',
    receiver.id,
    INSPECT_FORMAT,
  );
  need(seen.running === false, 'wire-stop');
  receiver.stopped = true;
}

/**
 * Remove only what this attempt created, reverifying each ID immediately before. Anything unknown
 * throws and leaves the resources and the private directory for deliberate recovery.
 */
async function removeReceiver(run, receiver) {
  // A run without an acknowledged ID may still settle in the daemon: nothing is looked up or removed.
  need(!receiver.runAttempted || receiver.id, 'wire-receiver-unknown');
  if (receiver.id) {
    if (!receiver.stopped) await stopReceiver(run, receiver);
    await inspectOwned(run, 'container', receiver.id, INSPECT_FORMAT);
    await docker(run, ['container', 'rm', receiver.id], 'wire-remove');
  }
  if (receiver.networkAttempted) {
    need(receiver.networkId, 'wire-network-unknown');
    await inspectOwned(run, 'network', receiver.networkId, NETWORK_FORMAT);
    await docker(run, ['network', 'rm', receiver.networkId], 'wire-remove');
  }
}

async function startReceiver(run, caseId, receiver) {
  const { args, driver, roots, wirePort, image } = run;
  need((await driver.listening(wirePort)) === false, 'wire-port-busy');
  Object.assign(
    receiver,
    createReceiverFiles(dirname(args.root), receiver.name),
  );
  const network = `${receiver.name}-net`;
  checkpoint(run);
  receiver.networkAttempted = true;
  const networkId = await docker(
    run,
    [
      'network',
      'create',
      '--driver',
      'bridge',
      '--label',
      `${WIRE_LABEL}=${args.trial}`,
      network,
    ],
    'wire-network',
  );
  need(isHex(networkId, 64), 'wire-network');
  receiver.networkId = networkId;
  const input = {
    caseId,
    roots,
    context: args.context,
    trial: args.trial,
    name: receiver.name,
    network,
    image,
    uid: process.getuid(),
    gid: process.getgid(),
    wirePort,
    configPath: receiver.configPath,
    recordsDir: receiver.recordsDir,
    // docker.exe behind the Windows pipe resolves only the Windows form of a WSL path.
    hostPath: run.record.engineHost.startsWith('npipe:')
      ? (path) => driver.io.wslpath(path)
      : undefined,
  };
  const argv = receiverArgv(input);
  checkpoint(run);
  receiver.runAttempted = true;
  const id = await docker(run, argv.slice(2), 'wire-run');
  need(isHex(id, 64), 'wire-run');
  receiver.id = id;
  const seen = await inspectOwned(run, 'container', id, INSPECT_FORMAT);
  checkReceiver(seen, { ...input, id }, driver.io);

  // Reachability with the server's own issuer and A's client pair, whatever the case denies the app.
  const { server } = selectCase(caseId);
  const trust = identityFile(roots[server], 'ca.crt');
  const cert = identityFile(roots.a, 'client.crt');
  const key = identityFile(roots.a, 'client.key');
  const reached = await poll(driver, WIRE_DEADLINES_MS.handshake, () => {
    checkpoint(run);
    return driver.handshake({ port: wirePort, ca: trust, cert, key });
  });
  need(reached, 'wire-unobservable');
  return {
    mounted: {
      serverCert: fileHash(identityFile(roots[server], 'server.crt')),
      clientCa: fileHash(identityFile(roots.a, 'ca.crt')),
    },
    handshake: {
      ok: true,
      trustCa: fileHash(trust),
      clientCert: fileHash(cert),
    },
  };
}

/** Complete NUL-delimited role output with its terminal sentinel; values stay in memory. */
/** The values of one `config.emit` frame; a frame without its success sentinel refuses. */
function frameValues(text, code) {
  need(typeof text === 'string' && text.endsWith(`\0${SENTINEL}\0`), code);
  const entries = text
    .slice(0, -(SENTINEL.length + 2))
    .split('\0')
    .map((entry) => {
      const at = entry.indexOf('=');
      need(at > 0 && /^[A-Z][A-Z0-9_]*$/.test(entry.slice(0, at)), code);
      return [entry.slice(0, at), entry.slice(at + 1)];
    });
  need(new Set(entries.map(([key]) => key)).size === entries.length, code);
  return Object.fromEntries(entries);
}

function loadRole(run, role) {
  let text;
  try {
    text = run.driver.emit(run.args.root, role);
  } catch {
    throw new Refusal('wire-role');
  }
  return frameValues(text, 'wire-role');
}

function loadRoles(run) {
  const { record, driver } = run;
  const api = loadRole(run, 'api');
  const web = loadRole(run, 'web');
  need(
    api.API_PORT === String(record.ports.api) &&
      web.PORT === String(record.ports.web) &&
      isText(api.DEV_API_TLS_CERT_FILE) &&
      WEB_TRUST_KEYS.every((key) => isText(web[key])),
    'wire-role',
  );
  // Only the synthetic OAuth application may ever be launched by a trial.
  need(
    api.GITHUB_CLIENT_ID === FIXTURE_CLIENT &&
      api.GITHUB_CLIENT_SECRET === FIXTURE_SECRET,
    'wire-oauth',
  );
  const secrets = [api, web]
    .flatMap((role) => Object.entries(role))
    .filter(
      ([key, value]) =>
        SECRET_KEY.test(key) && !key.endsWith('_FILE') && value.length >= 8,
    )
    .map(([, value]) => value);
  const host = hostEnv(driver.env);
  run.roles = { api: { ...host, ...api }, web: { ...host, ...web } };
  run.apiCert = api.DEV_API_TLS_CERT_FILE;
  run.canaries = [
    ...new Set([...REQUEST_CANARIES, FIXTURE_SECRET, ...secrets]),
  ];
}

function webEnv(run) {
  const base = { ...run.roles.web };
  const trust = {};
  for (const key of WEB_TRUST_KEYS) {
    trust[key] = base[key];
    delete base[key];
  }
  return {
    ...wireChildEnv('W-A+', {
      roleEnv: base,
      roots: run.roots,
      wirePort: run.wirePort,
    }),
    ...trust,
  };
}

async function answered(run, options) {
  try {
    const { status } = await run.driver.request({
      timeoutMs: WIRE_DEADLINES_MS.request,
      ...options,
    });
    return status;
  } catch {
    return null;
  }
}

async function launch(run, children, kind, env) {
  const { driver, record, args } = run;
  const port = record.ports[kind];
  need((await driver.listening(port)) === false, 'wire-port-busy');
  const cwd = join(args.root, 'apps', kind);
  let command;
  if (kind === 'api') {
    need(existsSync(join(cwd, 'dist/src/main.js')), 'wire-not-built');
    command = { file: 'node', args: ['dist/src/main.js'] };
  } else {
    for (const name of [
      '.env',
      '.env.local',
      '.env.development',
      '.env.development.local',
    ]) {
      need(lstatOrNull(join(cwd, name)) === null, 'wire-web-env');
    }
    command = {
      file: 'pnpm',
      args: [
        'exec',
        'next',
        'dev',
        '--hostname',
        '127.0.0.1',
        '--port',
        String(port),
      ],
    };
  }
  checkpoint(run);
  const child = driver.spawn({ ...command, cwd, env });
  children.push({ kind, child });
  need(
    Number.isSafeInteger(child.pid) && child.pid > 1 && child.startTicks,
    'wire-launch',
  );
  const target =
    kind === 'api'
      ? { port, ca: run.apiCert, method: 'GET', path: '/healthz/ready' }
      : { port, method: 'GET', path: '/' };
  const limit = WIRE_DEADLINES_MS[`${kind}Ready`];
  const status = await poll(driver, limit, async () => {
    checkpoint(run);
    need(child.exited() === null, 'wire-app-exited');
    return (await answered(run, target)) === 200;
  });
  need(status, 'wire-unhealthy');
  need(child.exited() === null, 'wire-app-exited');
  return child;
}

/** The fixed provider-free request set; returns the 404's requestId from the API's own stdout. */
async function exercise(run, api) {
  const { driver, record } = run;
  const [query, cookie, header, body] = REQUEST_CANARIES;
  const target = { port: record.ports.api, ca: run.apiCert };
  const send = (method, path, extra) =>
    answered(run, { ...target, method, path, ...extra });
  need((await send('GET', '/healthz/live')) === 200, 'wire-request');
  need((await send('GET', '/healthz/ready')) === 200, 'wire-request');
  need(
    (await send('GET', `/api/nonexistent?wire=${query}`)) === 404,
    'wire-request',
  );
  const refused = await send('POST', '/api/anything', {
    headers: {
      origin: 'https://refused.invalid',
      cookie: `wire=${cookie}`,
      'x-wire-canary': header,
      'content-type': 'text/plain',
    },
    body,
  });
  need(refused >= 400 && refused < 500, 'wire-request');
  const requestId = await poll(driver, WIRE_DEADLINES_MS.witness, () => {
    checkpoint(run);
    for (const line of api.output().split('\n')) {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (
        entry?.msg === STATIC_BODY &&
        entry.status === 404 &&
        entry.method === 'GET' &&
        Number.isFinite(entry.responseTime) &&
        isUuid(entry.requestId)
      ) {
        return entry.requestId;
      }
    }
    return null;
  });
  need(requestId, 'wire-no-completion');
  return requestId;
}

/** Hold for the export window, failing as soon as either record file reaches its bound. */
async function observeWindow(run, recordsDir, started) {
  const { driver } = run;
  while (driver.now() - started < WIRE_DEADLINES_MS.observe) {
    checkpoint(run);
    await driver.sleep(POLL_MS);
    for (const signal of ['logs', 'metrics']) {
      const stat = lstatOrNull(join(recordsDir, `${signal}.json`));
      need(
        stat === null || stat.size < BigInt(WIRE_FILE_LIMIT),
        'wire-oversize',
      );
    }
  }
}

/** At the end of the window the same processes are still alive and still answer. */
async function stillResponsive(run, children) {
  checkpoint(run);
  const { ports } = run.record;
  for (const { kind, child } of children) {
    need(child.exited() === null, 'wire-app-exited');
    const target =
      kind === 'api'
        ? { port: ports.api, ca: run.apiCert, path: '/healthz/ready' }
        : { port: ports.web, path: '/' };
    need(
      (await answered(run, { ...target, method: 'GET' })) === 200,
      'wire-unresponsive',
    );
    need(child.exited() === null, 'wire-app-exited');
  }
}

/** SIGTERM within the deadline. A forced kill is a failure; a child that survives it is unknown. */
async function stopApp(run, { kind, child }) {
  const gone = () => child.exited() !== null && !child.alive();
  // A failed launch is never a successful settlement, even once its streams have closed.
  const clean = () => !child.failed?.();
  if (gone()) return clean();
  child.signal('SIGTERM');
  if (await poll(run.driver, WIRE_DEADLINES_MS[`${kind}Stop`], gone)) {
    return clean();
  }
  child.signal('SIGKILL');
  need(
    await poll(run.driver, WIRE_DEADLINES_MS.kill, gone),
    'wire-app-unknown',
  );
  return false;
}

/**
 * One receiver with its applications. `primary` and `cleanup` are separate fixed codes; a cleanup
 * code other than 'ok' means state was retained and nothing further may run.
 */
async function trial(run, caseId, { web = false } = {}) {
  const receiver = { name: `offscreen-wire-${randomBytes(8).toString('hex')}` };
  const children = [];
  const result = { primary: 'ok', cleanup: 'ok', evidence: null };
  const fail = (error) => {
    if (result.primary === 'ok') {
      result.primary = error instanceof Refusal ? error.code : 'internal';
    }
  };
  let evidence;
  try {
    await readmit(run.args, run.deps, run.admission);
    const receiving = await startReceiver(run, caseId, receiver);
    const env = wireChildEnv(caseId, {
      roleEnv: run.roles.api,
      roots: run.roots,
      wirePort: run.wirePort,
    });
    const api = await launch(run, children, 'api', env);
    const webChild = web
      ? await launch(run, children, 'web', webEnv(run))
      : null;
    const completedRequestId = await exercise(run, api);
    if (webChild) {
      need(
        (await answered(run, {
          port: run.record.ports.web,
          method: 'GET',
          path: '/',
        })) === 200,
        'wire-request',
      );
    }
    // The window opens only once every application is healthy and the requests have completed.
    const started = run.driver.now();
    await observeWindow(run, receiver.recordsDir, started);
    const observedMs = Math.trunc(run.driver.now() - started);
    await stillResponsive(run, children);
    const hashOf = (path) => (path === undefined ? null : fileHash(path));
    evidence = {
      case: caseId,
      attemptId: receiver.name,
      source: run.args.source,
      image: run.image,
      endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
      configSha256: fileHash(receiver.configPath),
      ...receiving,
      app: {
        clientCert: hashOf(env.OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE),
        trustCa: hashOf(env.OTEL_EXPORTER_OTLP_CERTIFICATE),
        ambientCa: hashOf(env.NODE_EXTRA_CA_CERTS),
      },
      process: { pid: api.pid, startTicks: api.startTicks },
      healthy: true,
      completedRequestId,
      observedMs,
    };
  } catch (error) {
    fail(error);
  }

  let appSettled = true;
  // Web first: it is the API's client. One unknown child never skips stopping the other.
  for (const entry of [...children].reverse()) {
    try {
      appSettled = (await stopApp(run, entry)) && appSettled;
    } catch (error) {
      result.cleanup = error instanceof Refusal ? error.code : 'internal';
      fail(error);
    }
  }
  try {
    need(
      children.every(({ child }) =>
        run.canaries.every((canary) => !child.output().includes(canary)),
      ),
      'canary-leak',
    );
  } catch (error) {
    fail(error);
  }
  if (!appSettled) fail(new Refusal('wire-unsettled'));

  try {
    // The receiver is stopped (and so flushed) before its records are read.
    if (receiver.id) await stopReceiver(run, receiver);
    if (evidence && receiver.stopped) {
      result.evidence = {
        ...evidence,
        appSettled,
        receiverSettled: true,
        logs: readRecords(join(receiver.recordsDir, 'logs.json')),
        metrics: readRecords(join(receiver.recordsDir, 'metrics.json')),
      };
    }
  } catch (error) {
    fail(error);
  }
  try {
    await removeReceiver(run, receiver);
    need(
      (await run.driver.listening(run.wirePort)) === false,
      'wire-port-busy',
    );
  } catch (error) {
    result.cleanup = error instanceof Refusal ? error.code : 'internal';
  }
  result.directory = receiver.directory;
  return result;
}

/** The normal API+Web positive: the transport predicates, then the raw source contract. */
function checkCapture(run, evidence) {
  checkAttempt(evidence, selectCase('W-A+'), run.expected, new Set());
  checkCaptureContract(
    parseWireExport(evidence.logs, 'logs', run.canaries),
    parseWireExport(evidence.metrics, 'metrics', run.canaries),
  );
}

function discard(directory) {
  if (directory) rmSync(directory, { recursive: true, force: true });
}

/** Image pin, checkout identities and roles of one receiver phase, after admission. */
async function prepare(args, admission, deps) {
  const { record } = admission;
  const { driver, image: reference } = deps.wire;
  checkCapacity(args, admission);
  const run = {
    args,
    deps,
    admission,
    record,
    driver,
    wirePort: record.ports.wire,
    roots: { a: args.root, b: peerRoot(args.root) },
  };
  need(isText(reference) && /^[^-\s]\S*$/.test(reference), 'wire-pin');
  run.image = await docker(
    run,
    ['image', 'inspect', '--format', '{{.Id}}', reference],
    'wire-pin',
  );
  need(/^sha256:[0-9a-f]{64}$/.test(run.image), 'wire-pin');
  // Both checkouts' real identities, before any role secret is read or anything is launched.
  for (const root of Object.values(run.roots)) {
    try {
      need(realpathSync(root) === root, 'wire-identity');
      driver.identity(root);
    } catch {
      throw new Refusal('wire-identity');
    }
  }
  const identities = Object.fromEntries(
    Object.entries(run.roots).map(([member, root]) => [
      member,
      {
        serverCert: fileHash(identityFile(root, 'server.crt')),
        ca: fileHash(identityFile(root, 'ca.crt')),
        clientCert: fileHash(identityFile(root, 'client.crt')),
      },
    ]),
  );
  loadRoles(run);
  run.expected = {
    identities,
    image: run.image,
    source: args.source,
    wirePort: run.wirePort,
    canaries: run.canaries,
  };
  checkWireExpected(run.expected);

  return run;
}

const pinsLine = (phase, run) =>
  `${phase} pins source=${run.args.source} image=${run.image} config-sha256=${createHash(
    'sha256',
  )
    .update(receiverConfigText())
    .digest('hex')}`;

/**
 * G1-W: the API+Web capture, then the seven API-only cases. Admission and the image pin precede any
 * role read. The capture's raw records stay in its private directory.
 */
async function wire(args, admission, deps) {
  const run = { driver: deps.wire.driver };
  return interruptible(run, async () => {
    Object.assign(run, await prepare(args, admission, deps));
    return wireMatrix(run);
  });
}

async function wireMatrix(run) {
  const lines = [pinsLine('wire', run)];
  const note = (name, { primary, cleanup, evidence }) =>
    lines.push(
      `wire ${name} primary=${primary} cleanup=${cleanup} observed-ms=${evidence?.observedMs ?? '-'}`,
    );
  const capture = await trial(run, 'W-A+', { web: true });
  if (capture.primary === 'ok') {
    try {
      checkCapture(run, capture.evidence);
    } catch (error) {
      capture.primary = error instanceof Refusal ? error.code : 'internal';
    }
  }
  note('capture', capture);
  let retained = capture.cleanup !== 'ok';

  const attempts = [];
  const primaries = new Map();
  const passed = (id) =>
    evaluateWireMatrix(attempts, run.expected).cases.some(
      (c) => c.case === id && c.verdict === 'PASS',
    );
  for (const row of WIRE_CASES) {
    if (retained || run.interrupted || run.pressured) break;
    if (row.control && !passed(row.control)) continue;
    const result = await trial(run, row.id);
    note(row.id, result);
    primaries.set(row.id, result.primary);
    // A case with any primary failure contributes no evidence, so it can neither pass nor control.
    if (result.primary === 'ok' && result.cleanup === 'ok') {
      attempts.push(result.evidence);
    }
    if (result.cleanup !== 'ok') retained = true;
    else if (result.primary === 'ok' && passed(row.id)) {
      discard(result.directory);
    }
  }

  const matrix = evaluateWireMatrix(attempts, run.expected);
  for (const { case: id, verdict, code } of matrix.cases) {
    const primary = primaries.get(id);
    const failed = primary !== undefined && primary !== 'ok';
    lines.push(
      `verdict ${id} ${failed ? `FAIL ${primary}` : `${verdict} ${code ?? '-'}`}`,
    );
  }
  const pass =
    matrix.pass && capture.primary === 'ok' && !retained && !run.interrupted;
  lines.push(
    `${pass ? 'ok' : 'refuse'} wire retained=${retained ? 'yes' : 'no'} capture-field-contract=${capture.primary === 'ok' ? 'verified' : 'failed'}`,
  );
  const text = `${lines.join('\n')}\n`;
  return { code: pass ? 0 : 1, out: pass ? text : '', err: pass ? '' : text };
}

function startTicksOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch {
    return null;
  }
}

/** One owned child in its own process group, so `pnpm exec` descendants settle with it. */
function spawnOwned({ file, args, cwd, env }) {
  const child = spawn(file, args, {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return owned(child);
}

/**
 * One Node child with private IPC, detached so a terminal signal reaches only the parent. Settled
 * after its last message; signalled by exact PID and start ticks.
 */
function forkOwned({ file, cwd, env }) {
  const child = fork(file, [], {
    cwd,
    env,
    execArgv: [],
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const handle = owned(child);
  const messages = [];
  child.on('message', (message) => {
    if (messages.length <= SHUTDOWN_EVENT_LIMIT) messages.push(message);
  });
  const verified = () =>
    Boolean(handle.startTicks) &&
    !handle.leaderExited() &&
    startTicksOf(child.pid) === handle.startTicks;
  return {
    ...handle,
    messages: () => [...messages],
    verified,
    alive: () => handle.exited() === null,
    send(command) {
      if (child.connected) child.send(command, () => {});
    },
    signal(name) {
      if (verified()) child.kill(name);
    },
  };
}

/** A request whose client socket alone can be destroyed; `abort` resolves once that is observed. */
function openRequest({ port, ca, method, path, timeoutMs }) {
  let responded = false;
  const request = httpsRequest(
    {
      host: '127.0.0.1',
      port,
      method,
      path,
      agent: false,
      ca: readFileSync(ca),
      signal: globalThis.AbortSignal.timeout(timeoutMs),
    },
    (response) => {
      responded = true;
      response.resume();
    },
  );
  request.on('error', () => {});
  const closed = new Promise((done) => request.once('close', () => done(true)));
  request.end();
  return {
    responded: () => responded,
    abort() {
      request.destroy();
      return Promise.race([closed, delay(1000, false, { ref: false })]);
    },
  };
}

/**
 * The process group is signalled only while its leader is unreaped and still has the recorded start
 * ticks. A group that outlives its leader is unknown: its ID may be reused, so nothing is sent.
 * `exited` settles only on `close`, after the output pipes have drained.
 */
export function owned(
  child,
  {
    ticksOf = startTicksOf,
    kill = (pid, name) => process.kill(pid, name),
  } = {},
) {
  let output = '';
  let overflowed = false;
  let leaderExited = false;
  let failed = false;
  let exit = null;
  const collect = (chunk) => {
    if (output.length + chunk.length > WIRE_FILE_LIMIT) overflowed = true;
    else output += chunk;
  };
  child.stdout.setEncoding('utf8').on('data', collect);
  child.stderr.setEncoding('utf8').on('data', collect);
  child.on('error', () => (failed = true));
  child.on('exit', () => (leaderExited = true));
  child.on('close', (code, signal) => (exit = { code, signal }));
  const startTicks = child.pid ? ticksOf(child.pid) : null;
  const alive = () => {
    if (!child.pid) return false;
    try {
      kill(-child.pid, 0);
      return true;
    } catch (error) {
      return error.code !== 'ESRCH';
    }
  };
  return {
    pid: child.pid,
    startTicks,
    // Truncated output could hide a canary, so reaching the bound is a failure.
    output() {
      need(!overflowed, 'wire-oversize');
      return output;
    },
    exited: () => exit,
    leaderExited: () => leaderExited || exit !== null,
    failed: () => failed,
    alive,
    signal(name) {
      if (leaderExited || exit !== null) return;
      if (!startTicks || ticksOf(child.pid) !== startTicks) return;
      if (alive()) kill(-child.pid, name);
    },
  };
}

/** The real effects of the wire phase: argv arrays, explicit env, deadlines, no shell. */
export function wireDriver(env = process.env) {
  return {
    env,
    now: () => performance.now(),
    sleep: (ms) => delay(ms),
    headroom: (path) => {
      const meminfo = readFileSync('/proc/meminfo', 'utf8');
      const available = /^MemAvailable:\s+(\d+) kB$/m.exec(meminfo);
      const disk = statfsSync(path);
      return {
        availableMemoryBytes: available ? Number(available[1]) * 1024 : null,
        freeDiskBytes: disk.bavail * disk.bsize,
      };
    },
    emit: (root, role) => emit(root, role),
    identity: (root) => validateObservabilityIdentity(root, projectName(root)),
    io: realIo(),
    spawn: spawnOwned,
    fork: forkOwned,
    open: openRequest,
    signals: process,
    docker: (argv, { timeoutMs }) =>
      new Promise((done) => {
        execFile(
          'docker',
          argv,
          {
            env: hostEnv(env),
            timeout: timeoutMs,
            killSignal: 'SIGKILL',
            maxBuffer: RESPONSE_LIMIT,
          },
          (error, stdout) => {
            const code = error ? error.code : 0;
            done({ code: Number.isInteger(code) ? code : null, stdout });
          },
        );
      }),
    listening: (port) =>
      new Promise((done) => {
        const socket = netConnect({ host: '127.0.0.1', port });
        const settle = (value) => {
          socket.destroy();
          done(value);
        };
        socket.setTimeout(1000, () => settle(true));
        socket.on('connect', () => settle(true));
        socket.on('error', (error) => settle(error.code !== 'ECONNREFUSED'));
      }),
    // TLS 1.3 reports a client-certificate refusal only afterwards, so wait for the server's bytes.
    handshake: ({ port, ca, cert, key }) =>
      new Promise((done) => {
        const socket = tlsConnect({
          host: '127.0.0.1',
          port,
          ca: readFileSync(ca),
          cert: readFileSync(cert),
          key: readFileSync(key),
          ALPNProtocols: ['h2'],
        });
        const settle = (value) => {
          socket.destroy();
          done(value);
        };
        socket.setTimeout(REQUEST_TIMEOUT_MS, () => settle(false));
        socket.on('secureConnect', () => {
          socket.write('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n');
          socket.write(Buffer.from([0, 0, 0, 4, 0, 0, 0, 0, 0]));
        });
        socket.on('data', () => settle(socket.authorized));
        socket.on('error', () => settle(false));
        socket.on('close', () => settle(false));
      }),
    request: ({ port, ca, method, path, headers, body, timeoutMs }) =>
      new Promise((done, fail) => {
        const send = ca ? httpsRequest : httpRequest;
        const request = send(
          {
            host: '127.0.0.1',
            port,
            method,
            path,
            headers,
            agent: false,
            signal: globalThis.AbortSignal.timeout(timeoutMs),
            ...(ca ? { ca: readFileSync(ca) } : {}),
          },
          (response) => {
            response.resume();
            done({ status: response.statusCode });
          },
        );
        request.on('error', () => fail(new Refusal('http-failed')));
        request.end(body);
      }),
  };
}

/** G1-S: the child's events in their only accepted order, each exactly once. */
export const SHUTDOWN_SEQUENCE = Object.freeze([
  'listening',
  'borrowers.held',
  'probe.begin',
  'admission.closed',
  'release.received',
  'probe.ok',
  'probe.end',
  'db.close.begin',
  'db.close.end',
  'telemetry.begin',
  'telemetry.end',
]);
export const SHUTDOWN_LIMITS_MS = Object.freeze({
  admission: 500,
  quiet: 200,
  release: 1500,
  exit: 15_000,
});
const SHUTDOWN_FAILURES = {
  'watchdog.fired': 'shutdown-watchdog',
  'fixture.failed': 'shutdown-fixture',
};
const SHUTDOWN_EVENT_LIMIT = 32;
const PARENT_TIMES = ['signalAt', 'admissionSeenAt', 'releaseAt', 'exitedAt'];

/**
 * Pure G1-S oracle. `events` are the child's IPC messages in arrival order; `parent` holds the
 * parent's own monotonic milliseconds; `exit` is null while the child has not settled.
 */
export function evaluateShutdown(evidence) {
  exactKeys(evidence, ['events', 'parent', 'exit'], 'shutdown-evidence');
  const { events, parent, exit } = evidence;
  need(exit !== null, 'shutdown-unsettled');
  need(
    Array.isArray(events) && events.length <= SHUTDOWN_EVENT_LIMIT,
    'shutdown-evidence',
  );
  const position = new Map();
  let last = 0;
  for (const [index, message] of events.entries()) {
    exactKeys(message, ['seq', 'event', 'at'], 'shutdown-evidence');
    const { seq, event, at } = message;
    need(
      seq === index + 1 && Number.isFinite(at) && at >= last,
      'shutdown-evidence',
    );
    last = at;
    if (Object.hasOwn(SHUTDOWN_FAILURES, event)) {
      throw new Refusal(SHUTDOWN_FAILURES[event]);
    }
    need(SHUTDOWN_SEQUENCE.includes(event), 'shutdown-evidence');
    need(!position.has(event), 'shutdown-duplicate');
    position.set(event, index);
  }
  need(
    ['probe.begin', 'probe.ok', 'probe.end'].every((e) => position.has(e)),
    'shutdown-probe',
  );
  need(position.size === SHUTDOWN_SEQUENCE.length, 'shutdown-missing');
  const before = (first, second) => position.get(first) < position.get(second);
  need(before('release.received', 'probe.end'), 'shutdown-probe-early');
  need(before('probe.end', 'db.close.begin'), 'shutdown-db-early');
  need(before('db.close.end', 'telemetry.begin'), 'shutdown-telemetry-early');
  need(
    SHUTDOWN_SEQUENCE.every((event, index) => position.get(event) === index),
    'shutdown-order',
  );

  exactKeys(parent, PARENT_TIMES, 'shutdown-evidence');
  const times = PARENT_TIMES.map((key) => parent[key]);
  need(
    times.every((t, i) => Number.isFinite(t) && (i === 0 || t >= times[i - 1])),
    'shutdown-evidence',
  );
  const { signalAt, admissionSeenAt, releaseAt, exitedAt } = parent;
  const limit = SHUTDOWN_LIMITS_MS;
  need(admissionSeenAt - signalAt <= limit.admission, 'shutdown-admission');
  need(releaseAt - admissionSeenAt >= limit.quiet, 'shutdown-quiet');
  need(releaseAt - signalAt <= limit.release, 'shutdown-release-late');
  need(exitedAt - signalAt <= limit.exit, 'shutdown-timeout');
  // Native Nest hooks end by re-raising the signal; any exit code is a failed shutdown.
  exactKeys(exit, ['code', 'signal'], 'shutdown-evidence');
  need(exit.code === null && exit.signal === 'SIGTERM', 'shutdown-exit');
  return {
    signalToReleaseMs: releaseAt - signalAt,
    signalToExitMs: exitedAt - signalAt,
  };
}

const SHUTDOWN_FIXTURE = 'apps/api/test/fixtures/d1-native-shutdown.mjs';
const SHUTDOWN_POLL_MS = 10;
// Below the child's 3 s release watchdog.
const SHUTDOWN_HOLD_MS = 2000;

/** Wait on the live child; a signal or an early exit ends the wait. */
const awaitChild = (run, child, limitMs, check) =>
  poll(
    run.driver,
    limitMs,
    () => {
      checkpoint(run);
      need(child.exited() === null, 'shutdown-child-exited');
      return check();
    },
    SHUTDOWN_POLL_MS,
  );

const emitted = (child, ...names) =>
  child.messages().some((message) => names.includes(message?.event));

/** The held-borrower scenario against the live child; `state` is what cleanup must undo. */
async function holdAndTerminate(run, state) {
  const { driver, record } = run;
  const { child } = state;
  const target = { port: record.ports.api, ca: run.apiCert, method: 'GET' };
  need(
    await awaitChild(run, child, WIRE_DEADLINES_MS.apiReady, () => {
      need(!emitted(child, 'fixture.failed'), 'shutdown-fixture');
      return emitted(child, 'listening');
    }),
    'shutdown-not-listening',
  );
  need(
    (await answered(run, { ...target, path: '/healthz/live' })) === 200,
    'shutdown-liveness',
  );
  // Both signals must already be at the receiver: a final flush is best effort, not evidence.
  need(
    await poll(driver, WIRE_DEADLINES_MS.observe, () => {
      checkpoint(run);
      need(child.exited() === null, 'shutdown-child-exited');
      return apiSignalsExported(run, state.recordsDir, completeLines);
    }),
    'shutdown-signals-absent',
  );
  checkpoint(run);
  state.held = true;
  child.send('hold');
  need(
    await awaitChild(run, child, SHUTDOWN_HOLD_MS, () =>
      emitted(child, 'borrowers.held'),
    ),
    'shutdown-not-held',
  );
  state.request = driver.open({
    ...target,
    path: '/healthz/ready',
    timeoutMs: WIRE_DEADLINES_MS.request,
  });
  need(
    await awaitChild(run, child, SHUTDOWN_LIMITS_MS.release, () =>
      emitted(child, 'probe.begin'),
    ),
    'shutdown-probe',
  );
  need(!state.request.responded(), 'shutdown-probe-early');
  need(await state.request.abort(), 'shutdown-abort');

  checkpoint(run);
  need(child.verified(), 'shutdown-identity');
  const signalAt = driver.now();
  child.signal('SIGTERM');
  need(
    await awaitChild(run, child, SHUTDOWN_LIMITS_MS.admission, () =>
      emitted(child, 'admission.closed'),
    ),
    'shutdown-admission',
  );
  const admissionSeenAt = driver.now();
  const stillHeld = () =>
    !emitted(
      child,
      'probe.end',
      'db.close.begin',
      'telemetry.begin',
      'watchdog.fired',
      'fixture.failed',
    );
  while (driver.now() - admissionSeenAt < SHUTDOWN_LIMITS_MS.quiet) {
    await driver.sleep(SHUTDOWN_POLL_MS);
    checkpoint(run);
    need(child.exited() === null && stillHeld(), 'shutdown-not-held');
  }
  const releaseAt = driver.now();
  need(
    releaseAt - signalAt <= SHUTDOWN_LIMITS_MS.release,
    'shutdown-release-late',
  );
  state.held = false;
  child.send('release');
  const exited = await poll(
    driver,
    signalAt + SHUTDOWN_LIMITS_MS.exit - driver.now(),
    () => {
      checkpoint(run);
      return child.exited() !== null;
    },
    SHUTDOWN_POLL_MS,
  );
  need(exited, 'shutdown-timeout');
  const exitedAt = driver.now();
  return evaluateShutdown({
    events: child.messages(),
    parent: { signalAt, admissionSeenAt, releaseAt, exitedAt },
    exit: child.exited(),
  });
}

/** While the receiver is writing, an unterminated last line is not yet evidence. */
const completeLines = (bytes) => bytes.subarray(0, bytes.lastIndexOf(10) + 1);

/** An API request completion log and a runtime metric point of that same process instance. */
function apiSignalsExported(run, directory, view = (bytes) => bytes) {
  const exported = (signal) =>
    parseWireExport(
      view(readRecords(join(directory, `${signal}.json`))),
      signal,
      run.canaries,
    ).filter((r) => r.service === 'game-api');
  const logged = new Set(
    exported('logs')
      .filter((r) =>
        r.items.some((i) => i.body === STATIC_BODY && isUuid(i.requestId)),
      )
      .map((r) => r.instance),
  );
  return exported('metrics').some(
    (r) =>
      logged.has(r.instance) &&
      r.items.some(
        (i) => Object.hasOwn(METRIC_FAMILIES, i.name) && i.points > 0,
      ),
  );
}

/** The final records, parsed strictly, separate from the ordering verdict. */
function checkApiSignals(run, directory) {
  need(apiSignalsExported(run, directory), 'shutdown-signals-absent');
}

/**
 * G1-S: one positive receiver and one forked instrumented API. `primary` is the ordering verdict,
 * `signals` the receiver's, `cleanup` the settlement of what this attempt owns.
 */
async function shutdownTrial(run) {
  const { args, driver, record } = run;
  const receiver = { name: `offscreen-wire-${randomBytes(8).toString('hex')}` };
  const state = { child: null, held: false, request: null };
  const result = { primary: 'ok', signals: 'not-checked', cleanup: 'ok' };
  const codeOf = (error) =>
    error instanceof Refusal ? error.code : 'internal';
  const fail = (error) => {
    if (result.primary === 'ok') result.primary = codeOf(error);
  };
  try {
    await readmit(args, run.deps, run.admission);
    need(
      existsSync(join(args.root, 'apps/api/dist/src/main.js')),
      'wire-not-built',
    );
    await startReceiver(run, 'W-A+', receiver);
    state.recordsDir = receiver.recordsDir;
    need(
      (await driver.listening(record.ports.api)) === false,
      'wire-port-busy',
    );
    checkpoint(run);
    state.child = driver.fork({
      file: join(args.root, SHUTDOWN_FIXTURE),
      cwd: args.root,
      env: wireChildEnv('W-A+', {
        roleEnv: run.roles.api,
        roots: run.roots,
        wirePort: run.wirePort,
      }),
    });
    need(
      Number.isSafeInteger(state.child.pid) &&
        state.child.pid > 1 &&
        state.child.startTicks,
      'wire-launch',
    );
    result.timing = await holdAndTerminate(run, state);
  } catch (error) {
    fail(error);
  }

  const { child } = state;
  try {
    // Release the gate first, then the bounded exact-PID termination.
    if (state.held) child.send('release');
    await state.request?.abort();
    if (child) {
      if (!(await stopApp(run, { kind: 'api', child }))) {
        fail(new Refusal('wire-unsettled'));
      }
      need(
        run.canaries.every((canary) => !child.output().includes(canary)),
        'canary-leak',
      );
    }
  } catch (error) {
    if (error.code === 'wire-app-unknown') result.cleanup = error.code;
    fail(error);
  }
  try {
    if (receiver.id) {
      await stopReceiver(run, receiver);
      if (child) {
        checkApiSignals(run, receiver.recordsDir);
        result.signals = 'ok';
      }
    }
  } catch (error) {
    result.signals = codeOf(error);
  }
  try {
    await removeReceiver(run, receiver);
    need((await driver.listening(run.wirePort)) === false, 'wire-port-busy');
  } catch (error) {
    result.cleanup = codeOf(error);
  }
  result.directory = receiver.directory;
  return result;
}

async function shutdown(args, admission, deps) {
  const run = { driver: deps.wire.driver };
  return interruptible(run, async () => {
    Object.assign(run, await prepare(args, admission, deps));
    const { primary, signals, cleanup, timing, directory } =
      await shutdownTrial(run);
    const retained = cleanup !== 'ok';
    const pass =
      primary === 'ok' && signals === 'ok' && !retained && !run.interrupted;
    if (pass) discard(directory);
    const ms = (value) => (value === undefined ? '-' : Math.trunc(value));
    const lines = [
      pinsLine('shutdown', run),
      `shutdown primary=${primary} signals=${signals} cleanup=${cleanup} signal-to-release-ms=${ms(timing?.signalToReleaseMs)} signal-to-exit-ms=${ms(timing?.signalToExitMs)}`,
      `${pass ? 'ok' : 'refuse'} shutdown retained=${retained ? 'yes' : 'no'} interrupted=${run.interrupted ? 'yes' : 'no'}`,
    ];
    const text = `${lines.join('\n')}\n`;
    return {
      code: pass ? 0 : 1,
      out: pass ? text : '',
      err: pass ? '' : text,
    };
  });
}

// Each executor receives the admission result.
const EXECUTORS = { observe, sample, wire, shutdown };

/** The real CLI inputs. */
export function cliDeps(options) {
  return {
    observations: realObservers(options),
    query: { auth: readGrafanaAdmin, scrape: readScrapePassword },
    wire: {
      driver: wireDriver(),
      image: SERVICE_SPECS.find(({ service }) => service === 'collector').image,
    },
  };
}

export async function run(argv, deps = {}) {
  try {
    const args = parseArgs(argv);
    if (args.phase === 'enroll') {
      const { member } = await enroll(args, deps);
      return { code: 0, out: `ok enroll ${member}\n`, err: '' };
    }
    const admission = await admit(args, deps);
    return await EXECUTORS[args.phase](args, admission, deps);
  } catch (error) {
    const code = error instanceof Refusal ? error.code : 'internal';
    return { code: code === 'usage' ? 2 : 1, out: '', err: `refuse ${code}\n` };
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  scrubEnvironment();
  const result = await run(process.argv.slice(2), cliDeps());
  process.stdout.write(result.out);
  process.stderr.write(result.err);
  process.exitCode = result.code;
}
