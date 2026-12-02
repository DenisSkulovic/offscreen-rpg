import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export const NATIVE_MANIFEST_FORMAT = 'library.native-target.v1' as const;
export const RUN_DEADLINE_MS = 45 * 60 * 1000;
export const BARRIER_DEADLINE_MS = 15_000;
export const LOOPBACK_CASE_DEADLINE_MS = 25_000;
export const MANIFEST_MAX_BYTES = 64 * 1024;
export const CREDENTIALS_MAX_BYTES = 16 * 1024;

const NONCE_RE = /^[0-9a-f]{16}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const GIT_SHA_RE = /^[0-9a-f]{40}$/;
const DECIMAL_RE = /^(0|[1-9][0-9]{0,29})$/;
const DOCKER_ID_RE = /^[0-9a-f]{64}$/;
const DOCKER_IMAGE_RE = /^sha256:[0-9a-f]{64}$/;
const DIGEST_PIN_RE = /(^sha256:|@sha256:)[0-9a-f]{64}$/;
export const PROOF_LABEL_KEY = 'offscreen.library-proof' as const;
export const POSTGRES_SERVER_VERSION_NUM = '180007' as const;
const GIB = 1024 * 1024 * 1024;
export const RESOURCE_CAPS = {
  postgresMemoryBytesMax: 2 * GIB,
  postgresDiskBytesMin: 8 * GIB,
  storageMemoryBytesMax: 768 * 1024 * 1024,
  storageDiskBytesMax: 2 * GIB,
} as const;
/** CONSTRUCTION §§3.1,5.1,5.2 deadlines; asserted equal by offline tests. */
export const NATIVE_DEADLINES = {
  runMs: 45 * 60 * 1000,
  barrierMs: 15_000,
  loopbackCaseMs: 25_000,
  sqlPolicy: { policyMs: 5000, statementMs: 2000, lockMs: 1000 },
  stressSetup: { policyMs: 15_000, statementMs: 10_000, lockMs: 1000 },
  stressPhaseMs: 15 * 60 * 1000,
  storageHandler: { connectionTimeout: 2000, requestTimeout: 5000, socketTimeout: 5000 },
  sigkillAfterMs: 5000,
  portForwardReadyMs: 15_000,
} as const;
const FORBIDDEN_NAMES = new Set([
  'default', 'kube-system', 'kube-public', 'kube-node-lease',
  'postgres', 'template0', 'template1', 'offscreen', 'offscreen_dev', 'offscreen_test',
]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class NativeTargetError extends Error {
  readonly code: string;

  constructor(code: string, message: string = code) {
    super(message);
    this.name = 'NativeTargetError';
    this.code = code;
  }
}

export const refuse = (code: string, message?: string): never => {
  throw new NativeTargetError(code, message ?? code);
};

export type NativeManifestPermissions = Readonly<{
  preflight: boolean;
  migrate: boolean;
  run: boolean;
  restart: boolean;
}>;

export type NativeManifestPostgres = Readonly<{
  containerId: string;
  imageId: string;
  host: string;
  port: number;
  dbName: string;
  role: string;
  systemIdentifier: string;
  databaseOid: string;
  dataDir: string;
  mountSource: string;
  mountDestination: string;
}>;

export type NativeRetainedVolume = Readonly<{
  pvcName: string;
  pvcUid: string;
  pvName: string;
  pvUid: string;
}>;

export type NativeStorageScope = Readonly<{
  scopeId: string;
  bucket: string;
  region: string;
  endpoint: string;
  namespaceDigest: string;
}>;

export type NativeManifestStorage = Readonly<{
  context: string;
  clusterUid: string;
  namespace: string;
  namespaceUid: string;
  deploymentName: string;
  deploymentUid: string;
  containerName: string;
  imageId: string;
  serviceName: string;
  serviceUid: string;
  podUid: string;
  replicaSetUid: string;
  servicePort: number;
  localPort: number;
  retainedVolumes: readonly NativeRetainedVolume[];
  deploymentId: string;
  scopes: readonly NativeStorageScope[];
}>;

export type NativeManifestResource = Readonly<{
  postgresMemoryBytes: number;
  postgresDiskBytes: number;
  storageMemoryBytes: number;
  storageDiskBytes: number;
}>;

export type NativeManifest = Readonly<{
  format: typeof NATIVE_MANIFEST_FORMAT;
  sourceSha: string;
  nonce: string;
  authorizationId: string;
  repoRoot: string;
  postgres: NativeManifestPostgres;
  storage: NativeManifestStorage;
  credentialsFile: string;
  resource: NativeManifestResource;
  permissions: NativeManifestPermissions;
  manifestDigest: string;
}>;

export type NativeCredentials = Readonly<{
  postgresPassword: string;
  storage: ReadonlyArray<{
    scopeId: string;
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
  }>;
}>;

export type NativePhase = 'preflight' | 'run' | 'resume';

function assertExactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  label: string,
  optional: readonly string[] = [],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key) && !optional.includes(key)) {
      refuse('unknown-field', `${label}: unknown field ${key}`);
    }
  }
  for (const key of allowed) {
    if (!(key in value)) {
      refuse('missing-field', `${label}: missing field ${key}`);
    }
  }
}

function parseNonemptyString(value: unknown, label: string, maxLen = 4096): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLen || value.includes('\0')) {
    refuse('invalid-field', label);
  }
  return value as string;
}

function parseSha256(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 64);
  if (!SHA_RE.test(text)) {
    refuse('invalid-digest', label);
  }
  return text;
}

function parseGitSha(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 128);
  if (!GIT_SHA_RE.test(text)) {
    refuse('invalid-source-sha', label);
  }
  return text;
}

function parseDecimal(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 30);
  if (!DECIMAL_RE.test(text)) {
    refuse('invalid-field', `${label} must be canonical decimal`);
  }
  return text;
}

function parseAbsPosix(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 1024);
  if (!text.startsWith('/') || path.posix.normalize(text) !== text.replace(/(.)\/$/, '$1')
    || text.split('/').includes('..')) {
    refuse('unsafe-path', label);
  }
  return text;
}

function parseUuid(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 36);
  if (!UUID_RE.test(text)) {
    refuse('invalid-uuid', label);
  }
  return text;
}

function parsePort(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65_535) {
    refuse('invalid-port', label);
  }
  return value as number;
}

function parseResourceBytes(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    refuse('invalid-resource', `${label} outside supported cap`);
  }
  return value as number;
}

function parseBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    refuse('invalid-field', label);
  }
  return value as boolean;
}

function parseNonce(value: unknown): string {
  const nonce = parseNonemptyString(value, 'nonce', 16);
  if (!NONCE_RE.test(nonce)) {
    refuse('invalid-nonce', 'nonce must be 16 lowercase hex digits');
  }
  return nonce;
}

function parsePermissions(value: unknown): NativeManifestPermissions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', 'permissions');
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(o, ['preflight', 'migrate', 'run', 'restart'], 'permissions');
  return {
    preflight: parseBoolean(o.preflight, 'permissions.preflight'),
    migrate: parseBoolean(o.migrate, 'permissions.migrate'),
    run: parseBoolean(o.run, 'permissions.run'),
    restart: parseBoolean(o.restart, 'permissions.restart'),
  };
}

function parsePostgres(value: unknown): NativeManifestPostgres {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', 'postgres');
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(
    o,
    [
      'containerId',
      'imageId',
      'host',
      'port',
      'dbName',
      'role',
      'systemIdentifier',
      'databaseOid',
      'dataDir',
      'mountSource',
      'mountDestination',
    ],
    'postgres',
  );
  return {
    containerId: parseDockerId(o.containerId, 'postgres.containerId'),
    imageId: parseDockerImage(o.imageId, 'postgres.imageId'),
    host: parseNonemptyString(o.host, 'postgres.host', 256),
    port: parsePort(o.port, 'postgres.port'),
    dbName: parseNonemptyString(o.dbName, 'postgres.dbName', 256),
    role: parseNonemptyString(o.role, 'postgres.role', 256),
    systemIdentifier: parseDecimal(o.systemIdentifier, 'postgres.systemIdentifier'),
    databaseOid: parseDecimal(o.databaseOid, 'postgres.databaseOid'),
    dataDir: parseAbsPosix(o.dataDir, 'postgres.dataDir'),
    mountSource: parseAbsPosix(o.mountSource, 'postgres.mountSource'),
    mountDestination: parseAbsPosix(o.mountDestination, 'postgres.mountDestination'),
  };
}

function parseDockerId(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 64);
  if (!DOCKER_ID_RE.test(text)) {
    refuse('invalid-field', `${label} must be the full 64-hex container id`);
  }
  return text;
}

function parseDockerImage(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 80);
  if (!DOCKER_IMAGE_RE.test(text)) {
    refuse('invalid-field', `${label} must be sha256:<64hex>`);
  }
  return text;
}

function parseRetainedVolume(value: unknown, index: number): NativeRetainedVolume {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', `storage.retainedVolumes[${index}]`);
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(o, ['pvcName', 'pvcUid', 'pvName', 'pvUid'], `storage.retainedVolumes[${index}]`);
  return {
    pvcName: parseNonemptyString(o.pvcName, `storage.retainedVolumes[${index}].pvcName`, 253),
    pvcUid: parseUuid(o.pvcUid, `storage.retainedVolumes[${index}].pvcUid`),
    pvName: parseNonemptyString(o.pvName, `storage.retainedVolumes[${index}].pvName`, 253),
    pvUid: parseUuid(o.pvUid, `storage.retainedVolumes[${index}].pvUid`),
  };
}

function parseScope(value: unknown, index: number): NativeStorageScope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', `storage.scopes[${index}]`);
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(
    o,
    ['scopeId', 'bucket', 'region', 'endpoint', 'namespaceDigest'],
    `storage.scopes[${index}]`,
  );
  return {
    scopeId: parseUuid(o.scopeId, `storage.scopes[${index}].scopeId`),
    bucket: parseNonemptyString(o.bucket, `storage.scopes[${index}].bucket`, 256),
    region: parseNonemptyString(o.region, `storage.scopes[${index}].region`, 64),
    endpoint: parseNonemptyString(o.endpoint, `storage.scopes[${index}].endpoint`, 512),
    namespaceDigest: parseSha256(o.namespaceDigest, `storage.scopes[${index}].namespaceDigest`),
  };
}

function parseStorage(value: unknown): NativeManifestStorage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', 'storage');
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(
    o,
    [
      'context',
      'clusterUid',
      'namespace',
      'namespaceUid',
      'deploymentName',
      'deploymentUid',
      'containerName',
      'imageId',
      'serviceName',
      'serviceUid',
      'podUid',
      'replicaSetUid',
      'servicePort',
      'localPort',
      'retainedVolumes',
      'deploymentId',
      'scopes',
    ],
    'storage',
  );
  if (!Array.isArray(o.retainedVolumes) || !Array.isArray(o.scopes)) {
    refuse('invalid-field', 'storage collections');
  }
  const scopeEntries = o.scopes as unknown[];
  const volumeEntries = o.retainedVolumes as unknown[];
  if (scopeEntries.length === 0 || scopeEntries.length > 8) {
    refuse('invalid-scope-count', 'storage.scopes');
  }
  const scopeIds = new Set<string>();
  const buckets = new Set<string>();
  const scopes = scopeEntries.map((entry, index) => {
    const scope = parseScope(entry, index);
    if (scopeIds.has(scope.scopeId)) {
      refuse('duplicate-scope', scope.scopeId);
    }
    scopeIds.add(scope.scopeId);
    if (buckets.has(scope.bucket)) {
      refuse('duplicate-bucket', scope.bucket);
    }
    buckets.add(scope.bucket);
    return scope;
  });
  return {
    context: parseNonemptyString(o.context, 'storage.context', 256),
    clusterUid: parseUuid(o.clusterUid, 'storage.clusterUid'),
    namespace: parseNonemptyString(o.namespace, 'storage.namespace', 253),
    namespaceUid: parseUuid(o.namespaceUid, 'storage.namespaceUid'),
    deploymentName: parseNonemptyString(o.deploymentName, 'storage.deploymentName', 253),
    deploymentUid: parseUuid(o.deploymentUid, 'storage.deploymentUid'),
    containerName: parseNonemptyString(o.containerName, 'storage.containerName', 253),
    imageId: parseDigestPinnedImage(o.imageId, 'storage.imageId'),
    serviceName: parseNonemptyString(o.serviceName, 'storage.serviceName', 253),
    serviceUid: parseUuid(o.serviceUid, 'storage.serviceUid'),
    podUid: parseUuid(o.podUid, 'storage.podUid'),
    replicaSetUid: parseUuid(o.replicaSetUid, 'storage.replicaSetUid'),
    servicePort: parsePort(o.servicePort, 'storage.servicePort'),
    localPort: parsePort(o.localPort, 'storage.localPort'),
    retainedVolumes: volumeEntries.map((entry, index) => parseRetainedVolume(entry, index)),
    deploymentId: parseUuid(o.deploymentId, 'storage.deploymentId'),
    scopes,
  };
}

function parseDigestPinnedImage(value: unknown, label: string): string {
  const text = parseNonemptyString(value, label, 512);
  if (!DIGEST_PIN_RE.test(text)) {
    refuse('invalid-field', `${label} must be digest pinned (no tag, no latest)`);
  }
  return text;
}

function parseResource(value: unknown): NativeManifestResource {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('invalid-field', 'resource');
  }
  const o = value as Record<string, unknown>;
  assertExactKeys(
    o,
    ['postgresMemoryBytes', 'postgresDiskBytes', 'storageMemoryBytes', 'storageDiskBytes'],
    'resource',
  );
  return {
    postgresMemoryBytes: parseResourceBytes(o.postgresMemoryBytes, 'resource.postgresMemoryBytes', 1, RESOURCE_CAPS.postgresMemoryBytesMax),
    postgresDiskBytes: parseResourceBytes(o.postgresDiskBytes, 'resource.postgresDiskBytes', RESOURCE_CAPS.postgresDiskBytesMin, Number.MAX_SAFE_INTEGER),
    storageMemoryBytes: parseResourceBytes(o.storageMemoryBytes, 'resource.storageMemoryBytes', 1, RESOURCE_CAPS.storageMemoryBytesMax),
    storageDiskBytes: parseResourceBytes(o.storageDiskBytes, 'resource.storageDiskBytes', 1, RESOURCE_CAPS.storageDiskBytesMax),
  };
}

/** Parse manifest JSON bytes without identity or digest binding checks. */
export function parseManifestJson(text: string): NativeManifest {
  if (Buffer.byteLength(text, 'utf8') > MANIFEST_MAX_BYTES) {
    refuse('manifest-too-large', 'manifest exceeds 64KiB');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    refuse('manifest-malformed', 'manifest JSON malformed');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    refuse('manifest-malformed', 'manifest root must be object');
  }
  const o = parsed as Record<string, unknown>;
  assertExactKeys(
    o,
    [
      'format',
      'sourceSha',
      'nonce',
      'authorizationId',
      'repoRoot',
      'postgres',
      'storage',
      'credentialsFile',
      'resource',
      'permissions',
      'manifestDigest',
    ],
    'manifest',
  );
  const format = parseNonemptyString(o.format, 'format', 64);
  if (format !== NATIVE_MANIFEST_FORMAT) {
    refuse('unsupported-format', format);
  }
  return {
    format: NATIVE_MANIFEST_FORMAT,
    sourceSha: parseGitSha(o.sourceSha, 'sourceSha'),
    nonce: parseNonce(o.nonce),
    authorizationId: parseNonemptyString(o.authorizationId, 'authorizationId', 256),
    repoRoot: parseNonemptyString(o.repoRoot, 'repoRoot', 4096),
    postgres: parsePostgres(o.postgres),
    storage: parseStorage(o.storage),
    credentialsFile: parseNonemptyString(o.credentialsFile, 'credentialsFile', 4096),
    resource: parseResource(o.resource),
    permissions: parsePermissions(o.permissions),
    manifestDigest: parseSha256(o.manifestDigest, 'manifestDigest'),
  };
}

export function readManifestFile(absolutePath: string): NativeManifest {
  if (!path.isAbsolute(absolutePath)) {
    refuse('manifest-path-relative', 'manifest path must be absolute');
  }
  const resolved = path.resolve(absolutePath);
  let raw = '';
  try {
    raw = fs.readFileSync(resolved, 'utf8');
  } catch {
    refuse('manifest-unreadable', 'manifest file unreadable');
  }
  return parseManifestJson(raw);
}

/** CONSTRUCTION §5.1 canonical digest array order (volumes by pvcUid, scopes by scopeId). */
export function canonicalDigestArray(
  manifest: Omit<NativeManifest, 'manifestDigest'>,
): readonly unknown[] {
  const pg = manifest.postgres;
  const st = manifest.storage;
  const volumes = [...st.retainedVolumes].sort((a, b) => (a.pvcUid < b.pvcUid ? -1 : a.pvcUid > b.pvcUid ? 1 : 0));
  const scopes = [...st.scopes].sort((a, b) => (a.scopeId < b.scopeId ? -1 : a.scopeId > b.scopeId ? 1 : 0));
  return [
    manifest.format,
    manifest.sourceSha,
    manifest.nonce,
    manifest.authorizationId,
    manifest.repoRoot,
    [
      pg.containerId,
      pg.imageId,
      pg.host,
      pg.port,
      pg.dbName,
      pg.role,
      pg.systemIdentifier,
      pg.databaseOid,
      pg.dataDir,
      pg.mountSource,
      pg.mountDestination,
    ],
    [
      st.context,
      st.clusterUid,
      st.namespace,
      st.namespaceUid,
      st.deploymentName,
      st.deploymentUid,
      st.containerName,
      st.imageId,
      st.serviceName,
      st.serviceUid,
      st.podUid,
      st.replicaSetUid,
      st.servicePort,
      st.localPort,
      volumes.map((v) => [v.pvcName, v.pvcUid, v.pvName, v.pvUid]),
      st.deploymentId,
      scopes.map((s) => [s.scopeId, s.bucket, s.region, s.endpoint, s.namespaceDigest]),
    ],
    manifest.credentialsFile,
    [
      manifest.resource.postgresMemoryBytes,
      manifest.resource.postgresDiskBytes,
      manifest.resource.storageMemoryBytes,
      manifest.resource.storageDiskBytes,
    ],
    [
      manifest.permissions.preflight,
      manifest.permissions.migrate,
      manifest.permissions.run,
      manifest.permissions.restart,
    ],
  ];
}

export function computeManifestDigest(manifest: Omit<NativeManifest, 'manifestDigest'>): string {
  const canonical = JSON.stringify(canonicalDigestArray(manifest));
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}


// ---------------------------------------------------------------------------
// Pure target guards. Nothing below this line connects, spawns or deletes unless
// an explicit dependency object is supplied by the caller.
// ---------------------------------------------------------------------------

function assertNotForbidden(manifest: NativeManifest): void {
  const names = [
    manifest.postgres.dbName,
    manifest.postgres.role,
    manifest.storage.namespace,
    manifest.storage.context,
  ];
  for (const name of names) {
    if (FORBIDDEN_NAMES.has(name) || /prod/i.test(name)) {
      refuse('forbidden-target', 'target name is forbidden or production-like');
    }
  }
}

function assertNonceBindings(manifest: NativeManifest): void {
  const { nonce } = manifest;
  const expectedDb = `offscreen_lib_${nonce}`;
  const expectedNs = `offscreen-lib-${nonce}`;
  if (manifest.postgres.dbName !== expectedDb || manifest.postgres.role !== expectedDb) {
    refuse('nonce-db-mismatch', 'postgres dbName/role must match offscreen_lib_<nonce>');
  }
  if (manifest.storage.namespace !== expectedNs) {
    refuse('nonce-namespace-mismatch', 'storage.namespace must match offscreen-lib-<nonce>');
  }
  const expectedBuckets = new Set(
    manifest.storage.scopes.map((_, index) => `lib-${nonce}-${String(index).padStart(2, '0')}`),
  );
  const expectedEndpoint = `http://127.0.0.1:${manifest.storage.localPort}`;
  for (const scope of manifest.storage.scopes) {
    if (!expectedBuckets.has(scope.bucket)) {
      refuse('nonce-bucket-mismatch', 'scope bucket must be lib-<nonce>-<two-digit-index>');
    }
    if (scope.endpoint !== expectedEndpoint) {
      refuse('endpoint-mismatch', 'scope endpoint must be http://127.0.0.1:<localPort>');
    }
  }
  if (manifest.storage.retainedVolumes.length === 0 || manifest.storage.retainedVolumes.length > 8) {
    refuse('invalid-volume-count', 'storage.retainedVolumes');
  }
  const pvc = new Set(manifest.storage.retainedVolumes.map((v) => v.pvcUid));
  const pv = new Set(manifest.storage.retainedVolumes.map((v) => v.pvUid));
  if (pvc.size !== manifest.storage.retainedVolumes.length || pv.size !== pvc.size) {
    refuse('duplicate-volume', 'retained volumes must be unique');
  }
  if (manifest.postgres.port === manifest.storage.localPort) {
    refuse('port-conflict', 'postgres port and storage local port must differ');
  }
}

function assertLoopbackHost(manifest: NativeManifest): void {
  if (manifest.postgres.host !== '127.0.0.1') {
    refuse('non-loopback-host', 'postgres.host must be 127.0.0.1');
  }
}

function assertDigestMatch(manifest: NativeManifest): void {
  const { manifestDigest, ...rest } = manifest;
  const expected = computeManifestDigest(rest);
  if (manifestDigest !== expected) {
    refuse('digest-mismatch', 'manifestDigest does not match canonical digest');
  }
}

function assertStructure(manifest: NativeManifest): void {
  const dataRel = path.posix.relative(manifest.postgres.mountDestination, manifest.postgres.dataDir);
  if (dataRel.startsWith('..') || path.posix.isAbsolute(dataRel)) {
    refuse('datadir-outside-mount', 'postgres.dataDir must be inside mountDestination');
  }
  if (!path.isAbsolute(manifest.repoRoot) || path.resolve(manifest.repoRoot) !== manifest.repoRoot
    || manifest.repoRoot.split(path.sep).includes('..')) {
    refuse('unsafe-path', 'repoRoot must be a normalized absolute path');
  }
  if (manifest.permissions.run && !manifest.permissions.preflight) {
    refuse('permission-denied', 'run permission requires preflight permission');
  }
}

/** Read credentials through one fd: no symlink follow, owner-only, regular, bounded. */
export function readCredentialsFile(absolutePath: string): NativeCredentials {
  if (!path.isAbsolute(absolutePath) || path.normalize(absolutePath) !== absolutePath
    || absolutePath.split(path.sep).includes('..')) {
    refuse('credentials-path-escape', 'credentialsFile must be a normalized absolute path');
  }
  let lst!: fs.Stats;
  try {
    lst = fs.lstatSync(absolutePath);
  } catch {
    refuse('credentials-missing', 'credentials file missing');
  }
  if (lst.isSymbolicLink()) {
    refuse('credentials-symlink', 'credentials file must not be a symlink');
  }
  let fd = -1;
  try {
    fd = fs.openSync(absolutePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      refuse('credentials-not-file', 'credentials file must be a regular file');
    }
    if ((stat.mode & 0o777) !== 0o600) {
      refuse('credentials-mode', 'credentials file must be mode 0600');
    }
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) {
      refuse('credentials-owner', 'credentials file must be owned by the invoking user');
    }
    if (stat.size > CREDENTIALS_MAX_BYTES) {
      refuse('credentials-too-large', 'credentials file exceeds 16KiB');
    }
    return parseCredentialsJson(fs.readFileSync(fd, 'utf8'));
  } catch (error) {
    if (error instanceof NativeTargetError) {
      throw error;
    }
    return refuse('credentials-unreadable', 'credentials file unreadable');
  } finally {
    if (fd >= 0) {
      fs.closeSync(fd);
    }
  }
}

export function parseCredentialsJson(text: string): NativeCredentials {
  if (Buffer.byteLength(text, 'utf8') > CREDENTIALS_MAX_BYTES) {
    refuse('credentials-too-large', 'credentials exceed 16KiB');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refuse('credentials-malformed', 'credentials JSON malformed');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    refuse('credentials-malformed', 'credentials root must be object');
  }
  const o = parsed as Record<string, unknown>;
  assertExactKeys(o, ['postgresPassword', 'storage'], 'credentials');
  if (!Array.isArray(o.storage)) {
    refuse('invalid-field', 'credentials.storage');
  }
  const storage = (o.storage as unknown[]).map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      refuse('invalid-field', `credentials.storage[${index}]`);
    }
    const row = entry as Record<string, unknown>;
    const keys = row.sessionToken === undefined
      ? (['scopeId', 'accessKeyId', 'secretAccessKey'] as const)
      : (['scopeId', 'accessKeyId', 'secretAccessKey', 'sessionToken'] as const);
    assertExactKeys(row, keys, `credentials.storage[${index}]`);
    const out: { scopeId: string; accessKeyId: string; secretAccessKey: string; sessionToken?: string } = {
      scopeId: parseUuid(row.scopeId, `credentials.storage[${index}].scopeId`),
      accessKeyId: parseNonemptyString(row.accessKeyId, `credentials.storage[${index}].accessKeyId`, 256),
      secretAccessKey: parseNonemptyString(row.secretAccessKey, `credentials.storage[${index}].secretAccessKey`, 1024),
    };
    if (row.sessionToken !== undefined) {
      out.sessionToken = parseNonemptyString(row.sessionToken, `credentials.storage[${index}].sessionToken`, 2048);
    }
    return out;
  });
  return { postgresPassword: parseNonemptyString(o.postgresPassword, 'credentials.postgresPassword', 512), storage };
}

export function assertCredentialsScopeMatch(manifest: NativeManifest, credentials: NativeCredentials): void {
  if (credentials.storage.length !== manifest.storage.scopes.length) {
    refuse('credentials-scope-count', 'credentials.storage must match manifest scopes');
  }
  const ids = new Set(credentials.storage.map((row) => row.scopeId));
  if (ids.size !== credentials.storage.length) {
    refuse('credentials-scope-duplicate', 'duplicate credential scope');
  }
  for (const scope of manifest.storage.scopes) {
    if (!ids.has(scope.scopeId)) {
      refuse('credentials-scope-missing', `missing credential for scope ${scope.scopeId}`);
    }
  }
}

export type PhasePermissionContext = Readonly<{ pendingRestart?: boolean; hasJournal?: boolean }>;

export function assertPhasePermissions(
  phase: NativePhase,
  permissions: NativeManifestPermissions,
  context: PhasePermissionContext = {},
): void {
  if (phase === 'preflight') {
    if (!permissions.preflight) {
      refuse('permission-denied', 'preflight requires preflight permission');
    }
    return;
  }
  if (phase === 'run') {
    if (!permissions.preflight || !permissions.migrate || !permissions.run || !permissions.restart) {
      refuse('permission-denied', 'run requires preflight, migrate, run, and restart permissions');
    }
    return;
  }
  if (phase === 'resume') {
    if (!permissions.preflight || !permissions.run) {
      refuse('permission-denied', 'resume requires preflight and run permissions');
    }
    if (!context.hasJournal) {
      refuse('resume-without-journal', 'resume requires original journal');
    }
    if (context.pendingRestart && !permissions.restart) {
      refuse('resume-restart-held', 'pending restart requires restart permission');
    }
    return;
  }
  refuse('invalid-phase', 'unknown phase');
}

const authorized = new WeakSet<object>();

export type AuthorizedTarget = Readonly<{
  manifest: NativeManifest;
  credentials: NativeCredentials;
  phase: NativePhase;
}>;

/** Static manifest/credential/permission guard chain; performs only local file reads. */
export function validateAuthorizedManifest(manifest: NativeManifest): NativeCredentials {
  assertNotForbidden(manifest);
  assertLoopbackHost(manifest);
  assertNonceBindings(manifest);
  assertStructure(manifest);
  assertDigestMatch(manifest);
  const credentials = readCredentialsFile(manifest.credentialsFile);
  assertCredentialsScopeMatch(manifest, credentials);
  return credentials;
}

/** The only constructor of the brand required by every connecting/mutating function. */
export function authorizeTarget(
  manifest: NativeManifest,
  phase: NativePhase,
  context: PhasePermissionContext = {},
): AuthorizedTarget {
  const credentials = validateAuthorizedManifest(manifest);
  assertPhasePermissions(phase, manifest.permissions, context);
  const target: AuthorizedTarget = Object.freeze({ manifest, credentials, phase });
  authorized.add(target);
  return target;
}

export function assertAuthorized(target: AuthorizedTarget): void {
  if (typeof target !== 'object' || target === null || !authorized.has(target)) {
    refuse('not-authorized', 'operation requires an authorizeTarget() result');
  }
}

// --- Command builders: argv arrays only, never a shell string. ---

export function buildDockerInspectArgv(containerId: string): readonly string[] {
  return ['inspect', containerId] as const;
}

export function buildDockerExecDfArgv(containerId: string, dataDir: string): readonly string[] {
  return ['exec', containerId, 'df', '-PB1', dataDir] as const;
}

export function buildKubectlGetKubeSystemArgv(context: string): readonly string[] {
  return ['--context', context, 'get', 'namespace', 'kube-system', '-o', 'json'] as const;
}

export function buildKubectlGetNamespaceArgv(context: string, namespace: string): readonly string[] {
  return ['--context', context, 'get', 'namespace', namespace, '-o', 'json'] as const;
}

export function buildKubectlGetNamespacedArgv(
  context: string, namespace: string, kind: string, name: string,
): readonly string[] {
  return ['--context', context, '-n', namespace, 'get', `${kind}/${name}`, '-o', 'json'] as const;
}

export function buildKubectlGetPodsBySelectorArgv(
  context: string, namespace: string, selector: Readonly<Record<string, string>>,
): readonly string[] {
  const labels = Object.entries(selector).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join(',');
  return ['--context', context, '-n', namespace, 'get', 'pods', '-l', labels, '-o', 'json'] as const;
}

export function buildKubectlGetPvArgv(context: string, pvName: string): readonly string[] {
  return ['--context', context, 'get', `pv/${pvName}`, '-o', 'json'] as const;
}

export function buildKubectlPortForwardArgv(
  context: string, namespace: string, serviceName: string, localPort: number, servicePort: number,
): readonly string[] {
  return [
    '--context', context, '-n', namespace, 'port-forward', `service/${serviceName}`,
    `${localPort}:${servicePort}`, '--address', '127.0.0.1',
  ] as const;
}

export function buildKubectlRolloutStatusArgv(context: string, namespace: string, deploymentName: string): readonly string[] {
  return ['--context', context, '-n', namespace, 'rollout', 'status', `deployment/${deploymentName}`, '--timeout=120s'] as const;
}

/** JSON-patch for the retained restart: guards UID+resourceVersion, preserves annotations, adds one key. */
export function buildRestartPatch(
  manifest: NativeManifest,
  deployment: unknown,
  phase: string,
): Readonly<{ argv: readonly string[]; patch: readonly Record<string, unknown>[] }> {
  const dep = asRecord(deployment, 'deployment');
  const meta = asRecord(dep.metadata, 'deployment.metadata');
  if (meta.uid !== manifest.storage.deploymentUid || meta.name !== manifest.storage.deploymentName
    || meta.namespace !== manifest.storage.namespace) {
    refuse('restart-target-mismatch', 'deployment identity differs from manifest');
  }
  if (typeof meta.resourceVersion !== 'string' || meta.resourceVersion.length === 0) {
    refuse('restart-target-mismatch', 'deployment resourceVersion absent');
  }
  if (!/^[a-z0-9-]{1,32}$/.test(phase)) {
    refuse('invalid-phase', 'restart phase label');
  }
  const spec = asRecord(dep.spec, 'deployment.spec');
  const template = asRecord(spec.template, 'deployment.spec.template');
  const tmeta = template.metadata === undefined ? {} : asRecord(template.metadata, 'template.metadata');
  const existing = tmeta.annotations === undefined ? {} : asRecord(tmeta.annotations, 'template.annotations');
  const annotations = { ...existing, 'offscreen.library-proof/restart': `${manifest.nonce}-${phase}` };
  const patch: Record<string, unknown>[] = [
    { op: 'test', path: '/metadata/uid', value: manifest.storage.deploymentUid },
    { op: 'test', path: '/metadata/resourceVersion', value: meta.resourceVersion },
    { op: 'add', path: '/spec/template/metadata/annotations', value: annotations },
  ];
  return {
    argv: [
      '--context', manifest.storage.context, '-n', manifest.storage.namespace,
      'patch', `deployment/${manifest.storage.deploymentName}`, '--type=json', '-p', JSON.stringify(patch),
    ],
    patch,
  };
}

export const POSTGRES_READ_ONLY_IDENTITY_SQL =
  "BEGIN READ ONLY; SELECT current_database(),current_user,current_setting('server_version_num'),current_setting('server_encoding'),current_setting('data_directory'),(SELECT system_identifier::text FROM pg_control_system()),(SELECT oid::text FROM pg_database WHERE datname=current_database()); ROLLBACK;";

export function buildPostgresReadOnlyIdentityQuery(): string {
  return POSTGRES_READ_ONLY_IDENTITY_SQL;
}

export function buildPostgresDatabaseUrl(manifest: NativeManifest, password: string): string {
  const pg = manifest.postgres;
  if (pg.host !== '127.0.0.1') {
    refuse('non-loopback-host', 'postgres.host must be 127.0.0.1');
  }
  return `postgresql://${encodeURIComponent(pg.role)}:${encodeURIComponent(password)}@127.0.0.1:${pg.port}/${encodeURIComponent(pg.dbName)}`;
}

/** Explicit env map for readDatabaseConfig; no ambient env, no .env. */
export function buildNativeDatabaseEnv(url: string, component: 'migration' | 'runtime'): Record<string, string> {
  return {
    DATABASE_URL: url,
    DB_POOL_MAX: '4',
    DB_CONNECT_TIMEOUT_MS: '2000',
    DB_STATEMENT_TIMEOUT_MS: component === 'runtime' ? String(NATIVE_DEADLINES.sqlPolicy.statementMs) : '60000',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '10000',
    DB_MANAGED_QUEUE_MAX: '8',
    DB_MANAGED_ACQUIRE_TIMEOUT_MS: '5000',
  };
}

// --- Read-only verifiers over observed JSON. Each refuses with a stable code. ---

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('identity-mismatch', `${label} absent or malformed`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    refuse('identity-mismatch', `${label} absent or malformed`);
  }
  return value as unknown[];
}

function mismatch(label: string): never {
  return refuse('identity-mismatch', `${label} does not match the manifest`);
}

export function parseQuantityBytes(value: unknown): number {
  const m = typeof value === 'string' ? /^([0-9]+)(Ki|Mi|Gi|Ti)?$/.exec(value) : null;
  if (!m) {
    return refuse('identity-mismatch', 'unsupported resource quantity');
  }
  const mult = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4 }[(m[2] ?? '') as 'Ki'] ?? 1;
  const bytes = Number(m[1]) * mult;
  if (!Number.isSafeInteger(bytes)) {
    refuse('identity-mismatch', 'resource quantity out of range');
  }
  return bytes;
}

export function verifyDockerInspect(manifest: NativeManifest, inspectJson: unknown): void {
  const pg = manifest.postgres;
  const list = asArray(inspectJson, 'docker inspect');
  if (list.length !== 1) {
    mismatch('docker inspect result count');
  }
  const c = asRecord(list[0], 'container');
  if (c.Id !== pg.containerId) mismatch('container id');
  if (c.Image !== pg.imageId) mismatch('container image id');
  const config = asRecord(c.Config, 'container.Config');
  const labels = asRecord(config.Labels, 'container labels');
  if (labels[PROOF_LABEL_KEY] !== manifest.nonce) mismatch('container ownership label');
  const state = asRecord(c.State, 'container.State');
  if (state.Running !== true) mismatch('container running state');
  const host = asRecord(c.HostConfig, 'container.HostConfig');
  if (host.Memory !== manifest.resource.postgresMemoryBytes) mismatch('container memory limit');
  const net = asRecord(c.NetworkSettings, 'container.NetworkSettings');
  const ports = asRecord(net.Ports, 'container ports');
  const bindings = ports['5432/tcp'];
  const ok = Array.isArray(bindings) && bindings.length === 1
    && (() => {
      const b = asRecord(bindings[0], 'port binding');
      return b.HostIp === '127.0.0.1' && b.HostPort === String(pg.port);
    })();
  if (!ok) mismatch('container loopback port binding');
  const mounts = asArray(c.Mounts, 'container.Mounts');
  const hit = mounts.filter((m) => {
    const r = asRecord(m, 'mount');
    return r.Source === pg.mountSource && r.Destination === pg.mountDestination;
  });
  if (hit.length !== 1) mismatch('container data mount');
}

export function verifyDockerDf(manifest: NativeManifest, stdout: string): void {
  const lines = stdout.trim().split('\n');
  const fields = (lines[lines.length - 1] ?? '').trim().split(/\s+/);
  const avail = fields.length >= 6 && /^[0-9]+$/.test(fields[3] ?? '') ? Number(fields[3]) : -1;
  if (lines.length < 2 || avail < 0 || !Number.isSafeInteger(avail)) {
    refuse('identity-mismatch', 'df output malformed');
  }
  if (avail < manifest.resource.postgresDiskBytes) {
    refuse('resource-unavailable', 'insufficient free disk on owned data mount');
  }
}

/** Values in SELECT order; compares exact identity only. */
export function verifyPostgresIdentity(manifest: NativeManifest, row: readonly unknown[]): void {
  const pg = manifest.postgres;
  const want = [
    pg.dbName, pg.role, POSTGRES_SERVER_VERSION_NUM, 'UTF8', pg.dataDir, pg.systemIdentifier, pg.databaseOid,
  ];
  if (row.length !== want.length) mismatch('postgres identity row');
  want.forEach((expected, index) => {
    if (row[index] !== expected) mismatch(`postgres identity field ${index}`);
  });
}

type KubeMeta = Record<string, unknown>;

function verifyOwnedMeta(
  manifest: NativeManifest, obj: unknown, label: string, uid: string, name: string, namespaced: boolean,
): KubeMeta {
  const o = asRecord(obj, label);
  const meta = asRecord(o.metadata, `${label}.metadata`);
  if (meta.uid !== uid || meta.name !== name) mismatch(`${label} uid/name`);
  if (namespaced && meta.namespace !== manifest.storage.namespace) mismatch(`${label} namespace`);
  if (meta.deletionTimestamp !== undefined) mismatch(`${label} deletion state`);
  const labels = asRecord(meta.labels, `${label}.labels`);
  if (labels[PROOF_LABEL_KEY] !== manifest.nonce) mismatch(`${label} ownership label`);
  return o;
}

export function verifyKubeSystemNamespace(manifest: NativeManifest, obj: unknown): void {
  const meta = asRecord(asRecord(obj, 'kube-system').metadata, 'kube-system.metadata');
  if (meta.name !== 'kube-system' || meta.uid !== manifest.storage.clusterUid) mismatch('cluster uid');
}

export function verifyKubeNamespace(manifest: NativeManifest, obj: unknown): void {
  verifyOwnedMeta(manifest, obj, 'namespace', manifest.storage.namespaceUid, manifest.storage.namespace, false);
}

function controllerOf(meta: Record<string, unknown>, kind: string): Record<string, unknown> {
  const owners = asArray(meta.ownerReferences, 'ownerReferences');
  const hit = owners.map((x) => asRecord(x, 'ownerReference')).filter((x) => x.controller === true && x.kind === kind);
  if (hit.length !== 1) mismatch(`${kind} controller owner`);
  return hit[0]!;
}

function claimNames(podSpec: Record<string, unknown>): string[] {
  return asArray(podSpec.volumes ?? [], 'volumes')
    .map((v) => asRecord(v, 'volume').persistentVolumeClaim)
    .filter((v) => v !== undefined)
    .map((v) => String(asRecord(v, 'pvc volume').claimName))
    .sort();
}

function verifyPodSpecCommon(manifest: NativeManifest, podSpec: Record<string, unknown>, label: string): void {
  const containers = asArray(podSpec.containers, `${label}.containers`).map((c) => asRecord(c, 'container'));
  const c = containers.find((x) => x.name === manifest.storage.containerName);
  if (!c) mismatch(`${label} container name`);
  const limits = asRecord(asRecord(c!.resources, 'resources').limits, 'resource limits');
  const mem = parseQuantityBytes(limits.memory);
  if (mem !== manifest.resource.storageMemoryBytes) mismatch(`${label} memory limit`);
  const wanted = manifest.storage.retainedVolumes.map((v) => v.pvcName).sort();
  if (JSON.stringify(claimNames(podSpec)) !== JSON.stringify(wanted)) mismatch(`${label} retained volume claims`);
}

export function verifyKubeDeployment(manifest: NativeManifest, obj: unknown): Record<string, string> {
  const st = manifest.storage;
  const o = verifyOwnedMeta(manifest, obj, 'deployment', st.deploymentUid, st.deploymentName, true);
  const spec = asRecord(o.spec, 'deployment.spec');
  const template = asRecord(spec.template, 'deployment.spec.template');
  verifyPodSpecCommon(manifest, asRecord(template.spec, 'template.spec'), 'deployment');
  const tl = asRecord(asRecord(template.metadata, 'template.metadata').labels, 'template.labels');
  return tl as Record<string, string>;
}

export function verifyKubeService(
  manifest: NativeManifest, obj: unknown, templateLabels: Readonly<Record<string, string>>,
): Record<string, string> {
  const st = manifest.storage;
  const o = verifyOwnedMeta(manifest, obj, 'service', st.serviceUid, st.serviceName, true);
  const spec = asRecord(o.spec, 'service.spec');
  const selector = asRecord(spec.selector, 'service.selector') as Record<string, string>;
  const keys = Object.keys(selector);
  if (keys.length === 0 || keys.some((k) => templateLabels[k] !== selector[k])) mismatch('service selector');
  const ports = asArray(spec.ports, 'service.ports').map((p) => asRecord(p, 'service port'));
  if (!ports.some((p) => p.port === st.servicePort)) mismatch('service port');
  return selector;
}

export type PodExpectation =
  | Readonly<{ mode: 'manifest' }>
  | Readonly<{ mode: 'restarted'; previousPodUid: string }>;

export type ObservedPod = Readonly<{ podUid: string; replicaSetName: string; replicaSetUid: string }>;

export function verifyKubePods(manifest: NativeManifest, list: unknown, expect: PodExpectation): ObservedPod {
  const st = manifest.storage;
  const items = asArray(asRecord(list, 'pod list').items, 'pod list items');
  if (items.length !== 1) mismatch('exactly one selected pod');
  const pod = asRecord(items[0], 'pod');
  const meta = asRecord(pod.metadata, 'pod.metadata');
  if (meta.namespace !== st.namespace || meta.deletionTimestamp !== undefined) mismatch('pod namespace/state');
  const podUid = String(meta.uid);
  const owner = controllerOf(meta, 'ReplicaSet');
  if (expect.mode === 'manifest') {
    if (podUid !== st.podUid || owner.uid !== st.replicaSetUid) mismatch('pod/replicaset uid');
  } else if (podUid === expect.previousPodUid || podUid === st.podUid) {
    mismatch('restarted pod must be new');
  }
  const status = asRecord(pod.status, 'pod.status');
  if (status.phase !== 'Running') mismatch('pod phase');
  const ready = asArray(status.conditions, 'pod conditions').map((c) => asRecord(c, 'condition'))
    .some((c) => c.type === 'Ready' && c.status === 'True');
  if (!ready) mismatch('pod readiness');
  const cs = asArray(status.containerStatuses, 'containerStatuses').map((c) => asRecord(c, 'containerStatus'))
    .find((c) => c.name === st.containerName);
  if (!cs || cs.imageID !== st.imageId || cs.ready !== true) mismatch('pod container image/readiness');
  verifyPodSpecCommon(manifest, asRecord(pod.spec, 'pod.spec'), 'pod');
  return { podUid, replicaSetName: String(owner.name), replicaSetUid: String(owner.uid) };
}

export function verifyKubeReplicaSet(manifest: NativeManifest, obj: unknown, observed: ObservedPod): void {
  const meta = asRecord(asRecord(obj, 'replicaset').metadata, 'replicaset.metadata');
  if (meta.uid !== observed.replicaSetUid || meta.name !== observed.replicaSetName
    || meta.namespace !== manifest.storage.namespace) mismatch('replicaset identity');
  if (controllerOf(meta, 'Deployment').uid !== manifest.storage.deploymentUid) mismatch('replicaset deployment owner');
}

export function verifyKubeVolume(manifest: NativeManifest, vol: NativeRetainedVolume, pvc: unknown, pv: unknown): void {
  const p = verifyOwnedMeta(manifest, pvc, `pvc ${vol.pvcName}`, vol.pvcUid, vol.pvcName, true);
  const spec = asRecord(p.spec, 'pvc.spec');
  if (spec.volumeName !== vol.pvName) mismatch('pvc bound volume');
  if (asRecord(p.status, 'pvc.status').phase !== 'Bound') mismatch('pvc phase');
  const req = parseQuantityBytes(asRecord(asRecord(spec.resources, 'pvc.resources').requests, 'pvc.requests').storage);
  if (req > manifest.resource.storageDiskBytes) mismatch('pvc size');
  const v = asRecord(pv, 'pv');
  const vm = asRecord(v.metadata, 'pv.metadata');
  if (vm.uid !== vol.pvUid || vm.name !== vol.pvName) mismatch('pv uid/name');
  const claim = asRecord(asRecord(v.spec, 'pv.spec').claimRef, 'pv.claimRef');
  if (claim.namespace !== manifest.storage.namespace || claim.name !== vol.pvcName || claim.uid !== vol.pvcUid) {
    mismatch('pv claimRef');
  }
  if (asRecord(v.status, 'pv.status').phase !== 'Bound') mismatch('pv phase');
}

// --- Preflight orchestration: strictly ordered, read-only, fail-closed. ---

export type ExecResult = Readonly<{ status: number | null; stdout: string; stderr: string; error?: { code?: string } }>;
export type PreflightDeps = Readonly<{
  /** Runs one of git|docker|kubectl with an argv array, no shell. */
  exec: (command: 'git' | 'docker' | 'kubectl', argv: readonly string[]) => ExecResult;
  /** Opens a connection only when called; returns the 7 identity values. */
  pgIdentity: (url: string) => Promise<readonly unknown[]>;
}>;

export type PreflightReceipt = Readonly<{
  sourceSha: string;
  nonce: string;
  manifestDigest: string;
  steps: readonly string[];
  pod: ObservedPod;
}>;

function execJson(deps: PreflightDeps, command: 'docker' | 'kubectl', argv: readonly string[]): unknown {
  const r = deps.exec(command, argv);
  if (r.status !== 0 || r.error) {
    refuse('exec-failed', `${command} ${argv.includes('get') ? 'get' : argv[0] ?? ''} failed`);
  }
  try {
    return JSON.parse(r.stdout);
  } catch {
    return refuse('exec-failed', `${command} output not JSON`);
  }
}

export function verifyRepoBinding(manifest: NativeManifest, deps: PreflightDeps): void {
  const git = (...args: string[]): string => {
    const r = deps.exec('git', ['-C', manifest.repoRoot, ...args]);
    if (r.status !== 0 || r.error) {
      refuse('repo-mismatch', 'git read-only check failed');
    }
    return r.stdout.trim();
  };
  if (fs.realpathSync(git('rev-parse', '--show-toplevel')) !== fs.realpathSync(manifest.repoRoot)) {
    refuse('repo-mismatch', 'repoRoot is not the repository root');
  }
  if (git('rev-parse', 'HEAD') !== manifest.sourceSha) {
    refuse('repo-mismatch', 'HEAD differs from authorized sourceSha');
  }
  const dirty = git(
    'status', '--porcelain', '--', 'packages/domain/library', 'packages/foundation/db',
    ':(exclude)packages/domain/library/test-dist', ':(exclude)packages/domain/library/dist',
    ':(exclude)packages/foundation/db/dist',
  );
  if (dirty.length > 0) {
    refuse('repo-dirty', 'affected proof paths are not clean');
  }
}

export async function runNativePreflight(
  target: AuthorizedTarget,
  deps: PreflightDeps,
  expect: PodExpectation = { mode: 'manifest' },
): Promise<PreflightReceipt> {
  assertAuthorized(target);
  const { manifest, credentials } = target;
  const st = manifest.storage;
  const steps: string[] = [];
  const step = (name: string): void => {
    steps.push(name);
  };

  verifyRepoBinding(manifest, deps);
  step('repo');
  verifyDockerInspect(manifest, execJson(deps, 'docker', buildDockerInspectArgv(manifest.postgres.containerId)));
  step('docker-inspect');
  const df = deps.exec('docker', buildDockerExecDfArgv(manifest.postgres.containerId, manifest.postgres.dataDir));
  if (df.status !== 0 || df.error) {
    refuse('exec-failed', 'docker exec df failed');
  }
  verifyDockerDf(manifest, df.stdout);
  step('docker-df');
  // Connection happens only after owned container identity is verified.
  let row: readonly unknown[];
  try {
    row = await deps.pgIdentity(buildPostgresDatabaseUrl(manifest, credentials.postgresPassword));
  } catch (error) {
    if (error instanceof NativeTargetError) throw error;
    return refuse('pg-identity-failed', 'postgres read-only identity query failed');
  }
  verifyPostgresIdentity(manifest, row);
  step('postgres-identity');

  verifyKubeSystemNamespace(manifest, execJson(deps, 'kubectl', buildKubectlGetKubeSystemArgv(st.context)));
  step('kube-cluster');
  verifyKubeNamespace(manifest, execJson(deps, 'kubectl', buildKubectlGetNamespaceArgv(st.context, st.namespace)));
  step('kube-namespace');
  const templateLabels = verifyKubeDeployment(
    manifest, execJson(deps, 'kubectl', buildKubectlGetNamespacedArgv(st.context, st.namespace, 'deployment', st.deploymentName)),
  );
  step('kube-deployment');
  const selector = verifyKubeService(
    manifest, execJson(deps, 'kubectl', buildKubectlGetNamespacedArgv(st.context, st.namespace, 'service', st.serviceName)),
    templateLabels,
  );
  step('kube-service');
  const pod = verifyKubePods(manifest, execJson(deps, 'kubectl', buildKubectlGetPodsBySelectorArgv(st.context, st.namespace, selector)), expect);
  step('kube-pod');
  verifyKubeReplicaSet(
    manifest, execJson(deps, 'kubectl', buildKubectlGetNamespacedArgv(st.context, st.namespace, 'replicaset', pod.replicaSetName)), pod,
  );
  step('kube-replicaset');
  for (const vol of st.retainedVolumes) {
    verifyKubeVolume(
      manifest, vol,
      execJson(deps, 'kubectl', buildKubectlGetNamespacedArgv(st.context, st.namespace, 'pvc', vol.pvcName)),
      execJson(deps, 'kubectl', buildKubectlGetPvArgv(st.context, vol.pvName)),
    );
  }
  step('kube-volumes');
  return { sourceSha: manifest.sourceSha, nonce: manifest.nonce, manifestDigest: manifest.manifestDigest, steps, pod };
}

// --- Migration: public applyMigrations only, only after fresh identity verification. ---

export type MigrationDeps = Readonly<{
  verifyIdentity: () => Promise<readonly unknown[]>;
  applyMigrations: (env: Record<string, string>, migrationsFolder: string) => Promise<void>;
}>;

export async function applyOwnedMigrations(target: AuthorizedTarget, deps: MigrationDeps): Promise<void> {
  assertAuthorized(target);
  const { manifest, credentials } = target;
  if (target.phase !== 'run' || !manifest.permissions.migrate) {
    refuse('permission-denied', 'migration requires run phase and migrate permission');
  }
  verifyPostgresIdentity(manifest, await deps.verifyIdentity());
  await deps.applyMigrations(
    buildNativeDatabaseEnv(buildPostgresDatabaseUrl(manifest, credentials.postgresPassword), 'migration'),
    path.resolve(manifest.repoRoot, 'packages/foundation/db/migrations'),
  );
}

// --- Journal and executor exit receipts. ---

export const JOURNAL_FORMAT = 'library.native-journal.v1' as const;
export const MAX_EXECUTOR_RECEIPTS = 16;

export type ExitReceipt = Readonly<{
  executorId: string;
  exitReceiptId: string;
  phase: NativePhase;
  exitCode: number | null;
  signal: string | null;
  manifestDigest: string;
}>;

export type NativeJournal = Readonly<{
  format: typeof JOURNAL_FORMAT;
  manifestDigest: string;
  nonce: string;
  sourceSha: string;
  pendingRestart: boolean;
  holderUnknown: boolean;
  phases: readonly JournalPhase[];
  executors: readonly ExitReceipt[];
}>;

/** One supervisor-opened worker phase; bound to the owning selection and the executor that runs it. */
export type JournalPhase = Readonly<{
  phaseId: string;
  phase: NativePhase;
  executorId: string;
  selection: Readonly<{ kind: string; id: string }>;
  startedAt: string;
  endedAt?: string;
  outcome?: string;
}>;

export function newJournal(manifest: NativeManifest): NativeJournal {
  return {
    format: JOURNAL_FORMAT, manifestDigest: manifest.manifestDigest, nonce: manifest.nonce,
    sourceSha: manifest.sourceSha, pendingRestart: false, holderUnknown: false, phases: [], executors: [],
  };
}

export function parseJournalJson(text: string): NativeJournal {
  if (Buffer.byteLength(text, 'utf8') > MANIFEST_MAX_BYTES) refuse('journal-malformed', 'journal too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return refuse('journal-malformed', 'journal JSON malformed');
  }
  const o = asRecordJournal(raw);
  assertExactKeys(o, ['format', 'manifestDigest', 'nonce', 'sourceSha', 'pendingRestart', 'holderUnknown', 'phases', 'executors'], 'journal');
  if (o.format !== JOURNAL_FORMAT || typeof o.pendingRestart !== 'boolean' || typeof o.holderUnknown !== 'boolean'
    || !Array.isArray(o.phases) || !Array.isArray(o.executors) || o.executors.length > MAX_EXECUTOR_RECEIPTS) {
    refuse('journal-malformed', 'journal fields');
  }
  parseSha256(o.manifestDigest, 'journal.manifestDigest');
  parseNonce(o.nonce);
  parseGitSha(o.sourceSha, 'journal.sourceSha');
  return o as unknown as NativeJournal;
}

function asRecordJournal(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('journal-malformed', 'journal root');
  }
  return value as Record<string, unknown>;
}

/** Resume is only valid against the original journal, with a known-stopped holder. */
export function assertJournalMatchesManifest(manifest: NativeManifest, journal: NativeJournal): void {
  if (journal.manifestDigest !== manifest.manifestDigest || journal.nonce !== manifest.nonce
    || journal.sourceSha !== manifest.sourceSha) {
    refuse('journal-mismatch', 'journal does not belong to this manifest');
  }
  if (journal.holderUnknown) {
    refuse('holder-unknown', 'resume refuses until holder termination is proven by an owned exit receipt');
  }
  const last = journal.phases[journal.phases.length - 1];
  if (last && last.endedAt === undefined) {
    refuse('holder-unknown', 'last phase has no verified exit; operator must prove termination');
  }
  for (const r of journal.executors) {
    if (r.manifestDigest !== manifest.manifestDigest) refuse('journal-mismatch', 'executor receipt digest');
  }
}

/**
 * STRICT structural validation of the nested journal phases and executor exit receipts. It runs BEFORE any stopped-executor
 * list is derived from the journal and before any worker is launched; every violation is a typed refusal.
 * - phase ids and executor ids are unique; every phase belongs to this selection;
 * - at most `allowOpen` phases are open (unclosed); a closed phase has exactly one exit receipt of its own executor and
 *   phase kind, an open phase has none; no receipt is orphaned or duplicated;
 * - each receipt carries real exit evidence: exactly one of an integer exit code (0..255) or a signal name;
 * - phases are sequential, except live-holder (`nested`): the single probe phase is contained inside the holder phase.
 */
export function assertJournalIntegrity(
  journal: NativeJournal, opts: Readonly<{ selection: Readonly<{ kind: string; id: string }>; allowOpen: number; nested?: boolean }>,
): void {
  const phases = journal.phases as readonly unknown[];
  const executors = journal.executors as readonly unknown[];
  if (!Array.isArray(phases) || !Array.isArray(executors)) refuse('journal-malformed', 'journal phases/executors are not arrays');
  const phaseIds = new Set<string>();
  const phaseExecutors = new Set<string>();
  const times: { start: number; end: number | undefined }[] = [];
  let open = 0;
  for (const raw of phases) {
    if (typeof raw !== 'object' || raw === null) return refuse('journal-phase-malformed', 'phase is not an object');
    const p = raw as Partial<JournalPhase>;
    if (typeof p.phaseId !== 'string' || p.phaseId.length === 0 || typeof p.executorId !== 'string' || p.executorId.length === 0
      || (p.phase !== 'run' && p.phase !== 'resume') || typeof p.startedAt !== 'string'
      || (p.endedAt !== undefined && typeof p.endedAt !== 'string')) {
      return refuse('journal-phase-malformed', 'phase fields');
    }
    if (typeof p.selection !== 'object' || p.selection === null || p.selection.kind !== opts.selection.kind || p.selection.id !== opts.selection.id) {
      return refuse('journal-phase-selection', 'phase belongs to another selection');
    }
    if (phaseIds.has(p.phaseId)) return refuse('journal-phase-duplicate-id', 'duplicate phase id');
    if (phaseExecutors.has(p.executorId)) return refuse('journal-executor-duplicate', 'one executor owns two phases');
    phaseIds.add(p.phaseId);
    phaseExecutors.add(p.executorId);
    const start = Date.parse(p.startedAt);
    const end = p.endedAt === undefined ? undefined : Date.parse(p.endedAt);
    if (Number.isNaN(start) || (end !== undefined && (Number.isNaN(end) || end < start))) return refuse('journal-phase-malformed', 'phase timestamps');
    if (end === undefined) open += 1;
    times.push({ start, end });
  }
  if (open > opts.allowOpen) return refuse('journal-phase-unclosed', 'more phases are open than the running workers');
  if (opts.nested === true) {
    const first = phases[0] as JournalPhase | undefined;
    const second = phases[1] as JournalPhase | undefined;
    if (phases.length > 2 || (first !== undefined && first.phase !== 'run') || (second !== undefined && second.phase !== 'resume')) {
      return refuse('journal-phase-nesting', 'live-holder journal is not one holder phase and at most one probe phase');
    }
    if (second !== undefined) {
      const a = times[0]!;
      const b = times[1]!;
      if (b.start < a.start || (a.end !== undefined && (b.end === undefined || b.end > a.end))) {
        return refuse('journal-phase-nesting', 'probe phase is not contained in the holder phase');
      }
    }
  } else {
    for (let i = 0; i < times.length; i += 1) {
      const cur = times[i]!;
      if (cur.end === undefined && i < times.length - 1) return refuse('journal-phase-unclosed', 'a non-final phase is not closed');
      const next = times[i + 1];
      if (next !== undefined && cur.end !== undefined && next.start < cur.end) return refuse('journal-phase-nesting', 'phases overlap');
    }
  }
  const receiptIds = new Set<string>();
  const receiptExecutors = new Set<string>();
  for (const raw of executors) {
    if (typeof raw !== 'object' || raw === null) return refuse('journal-receipt-malformed', 'receipt is not an object');
    const r = raw as ExitReceipt;
    if (receiptExecutors.has(r.executorId)) return refuse('journal-receipt-duplicate', 'duplicate exit receipt for one executor');
    if (receiptIds.has(r.exitReceiptId)) return refuse('journal-receipt-duplicate', 'duplicate exit receipt id');
    receiptExecutors.add(r.executorId);
    receiptIds.add(r.exitReceiptId);
    if (r.manifestDigest !== journal.manifestDigest) return refuse('journal-receipt-digest', 'exit receipt belongs to another manifest');
    const owner = (phases as readonly JournalPhase[]).find((p) => p.executorId === r.executorId);
    if (owner === undefined || owner.phase !== r.phase) return refuse('journal-receipt-orphan', 'exit receipt has no phase of the same executor and kind');
    if (owner.endedAt === undefined) return refuse('journal-receipt-orphan', 'exit receipt belongs to an unclosed phase');
    const codeOk = r.exitCode !== null && Number.isInteger(r.exitCode) && r.exitCode >= 0 && r.exitCode <= 255;
    const signalOk = typeof r.signal === 'string' && r.signal.length > 0;
    if (r.exitCode !== null && !codeOk) return refuse('journal-exit-evidence', 'exit code is not a process exit code');
    if (r.signal !== null && !signalOk) return refuse('journal-exit-evidence', 'signal is not a signal name');
    if (!codeOk && !signalOk) return refuse('journal-exit-evidence', 'exit receipt has neither an exit code nor a signal');
    if (codeOk && signalOk) return refuse('journal-exit-evidence', 'exit receipt has both an exit code and a signal');
    if (owner.outcome === 'worker-exit-0' && r.exitCode !== 0) return refuse('journal-exit-evidence', 'phase outcome contradicts the exit receipt');
  }
  for (const p of phases as readonly JournalPhase[]) {
    if (p.endedAt !== undefined && !receiptExecutors.has(p.executorId)) return refuse('journal-phase-unreceipted', 'closed phase has no exit receipt');
  }
}

export function makeExitReceipt(
  manifest: NativeManifest, journal: NativeJournal, input: Readonly<{
    executorId: string; exitReceiptId: string; phase: NativePhase; exitCode: number | null; signal: string | null;
  }>,
): ExitReceipt {
  if (journal.executors.length >= MAX_EXECUTOR_RECEIPTS) {
    refuse('executor-cap', 'at most 16 stopped-executor receipts per run');
  }
  parseUuid(input.executorId, 'executorId');
  parseUuid(input.exitReceiptId, 'exitReceiptId');
  return { ...input, manifestDigest: manifest.manifestDigest };
}

// --- Stopped-holder checkpoint (R12-04 a): worker -> supervisor, finite and strictly validated. ---

export const CHECKPOINT_FORMAT = 'library.native-checkpoint.v1' as const;
export const MAX_CHECKPOINT_BYTES = 4 * 1024;
const CHECKPOINT_TEXT_RE = /^[\x20-\x7e]{1,256}$/;

export type NativeCheckpoint = Readonly<{
  format: typeof CHECKPOINT_FORMAT;
  selection: Readonly<{ kind: 'case' | 'group'; id: string }>;
  /**
   * Worker phase that produced it: the first (run) worker, or - for the attempt-cap sequence only - the second
   * attempt's (resume) worker, whose observed exit then backs the third recovery.
   */
  phase: 'run' | 'resume';
  /** Exact original recovery key (never rewritten for the fresh worker). */
  key: string;
  /** Namespace/identity the key belongs to. */
  namespace: string;
  /** Digest of the SQL state captured after the first effect settled. */
  sqlStateDigest: string;
  /** Executor that produced the checkpoint and later has an observed exit receipt. */
  executorId: string;
  originDelta: number;
  /** Production-recorded holder state read by the worker (never written by the test); absent for part-a checkpoints. */
  holderState?: 'stopped' | 'returned';
  /** Actual attempt number of the confirmed permit this holder held. */
  attemptNumber?: 1 | 2;
}>;

/** Strict, size-capped parse of an untrusted checkpoint (worker message, env or retained receipt). */
export function parseCheckpoint(raw: unknown): NativeCheckpoint {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return refuse('checkpoint-malformed', 'checkpoint root');
  let size: number;
  try { size = Buffer.byteLength(JSON.stringify(raw), 'utf8'); } catch { return refuse('checkpoint-malformed', 'checkpoint not serializable'); }
  if (size > MAX_CHECKPOINT_BYTES) return refuse('checkpoint-oversized', 'checkpoint exceeds the finite cap');
  const o = raw as Record<string, unknown>;
  assertExactKeys(
    o,
    ['format', 'selection', 'phase', 'key', 'namespace', 'sqlStateDigest', 'executorId', 'originDelta'],
    'checkpoint',
    ['holderState', 'attemptNumber'],
  );
  if (o.format !== CHECKPOINT_FORMAT || (o.phase !== 'run' && o.phase !== 'resume')) return refuse('checkpoint-malformed', 'checkpoint format/phase');
  if ('holderState' in o && o.holderState !== 'stopped' && o.holderState !== 'returned') return refuse('checkpoint-malformed', 'checkpoint holderState');
  if ('attemptNumber' in o && o.attemptNumber !== 1 && o.attemptNumber !== 2) return refuse('checkpoint-malformed', 'checkpoint attemptNumber');
  const sel = o.selection;
  if (typeof sel !== 'object' || sel === null || Array.isArray(sel)) return refuse('checkpoint-malformed', 'checkpoint selection');
  assertExactKeys(sel as Record<string, unknown>, ['kind', 'id'], 'checkpoint.selection');
  const { kind, id } = sel as Record<string, unknown>;
  if ((kind !== 'case' && kind !== 'group') || typeof id !== 'string' || !CHECKPOINT_TEXT_RE.test(id)) {
    return refuse('checkpoint-malformed', 'checkpoint selection fields');
  }
  if (typeof o.key !== 'string' || !CHECKPOINT_TEXT_RE.test(o.key)) return refuse('checkpoint-malformed', 'checkpoint key');
  if (typeof o.namespace !== 'string' || !CHECKPOINT_TEXT_RE.test(o.namespace)) return refuse('checkpoint-malformed', 'checkpoint namespace');
  parseSha256(o.sqlStateDigest, 'checkpoint.sqlStateDigest');
  parseUuid(o.executorId, 'checkpoint.executorId');
  if (typeof o.originDelta !== 'number' || !Number.isSafeInteger(o.originDelta) || o.originDelta < 0 || o.originDelta > 1_000_000) {
    return refuse('checkpoint-malformed', 'checkpoint originDelta');
  }
  return {
    format: CHECKPOINT_FORMAT, selection: { kind, id }, phase: o.phase, key: o.key, namespace: o.namespace,
    sqlStateDigest: o.sqlStateDigest as string, executorId: o.executorId as string, originDelta: o.originDelta,
    ...('holderState' in o ? { holderState: o.holderState as 'stopped' | 'returned' } : {}),
    ...('attemptNumber' in o ? { attemptNumber: o.attemptNumber as 1 | 2 } : {}),
  };
}

/**
 * Pure refusal gate before any recovery effect (supervisor resume AND the recovery worker): the retained
 * receipt must hold a strict checkpoint for exactly this selection, whose executor has an OBSERVED exit
 * receipt in the retained journal of this manifest, and no recovery worker may have started already.
 */
export function assertResumeCheckpoint(input: Readonly<{
  manifest: NativeManifest; journal: NativeJournal; receipt: unknown; selection: Readonly<{ kind: string; id: string }>;
  /** True when called by the recovery worker whose own resume phase is already open in the journal. */
  recoveryWorkerOpen?: boolean;
}>): NativeCheckpoint {
  const { manifest, journal, selection } = input;
  const receipt = input.receipt as { selection?: { kind?: unknown; id?: unknown }; status?: unknown; reason?: unknown; checkpoint?: unknown } | undefined;
  if (journal.manifestDigest !== manifest.manifestDigest || journal.nonce !== manifest.nonce || journal.sourceSha !== manifest.sourceSha) {
    return refuse('journal-mismatch', 'journal does not belong to this manifest');
  }
  if (journal.holderUnknown) return refuse('holder-unknown', 'no recovery after an unobserved holder exit');
  if (receipt === undefined || receipt === null || typeof receipt !== 'object') return refuse('checkpoint-missing', 'no retained receipt');
  if (receipt.selection?.kind !== selection.kind || receipt.selection?.id !== selection.id) {
    return refuse('selection-mismatch', 'receipt selection differs from the requested selection');
  }
  if (receipt.checkpoint === undefined) return refuse('checkpoint-missing', 'retained receipt has no checkpoint');
  const checkpoint = parseCheckpoint(receipt.checkpoint);
  if (checkpoint.selection.kind !== selection.kind || checkpoint.selection.id !== selection.id) {
    return refuse('checkpoint-mismatch', 'checkpoint selection differs');
  }
  if (receipt.status !== 'HOLD' || receipt.reason !== 'checkpoint-recorded') return refuse('checkpoint-not-pending', 'receipt is not awaiting recovery');
  // ordinal 1: the checkpoint came from the first (run) worker; ordinal 2 (attempt cap): from the second attempt's worker.
  const ordinal = checkpoint.phase === 'run' ? 1 : 2;
  const exit = journal.executors.find((e) => e.executorId === checkpoint.executorId);
  if (exit === undefined || exit.phase !== checkpoint.phase || exit.manifestDigest !== manifest.manifestDigest) {
    return refuse('checkpoint-exit-unobserved', 'checkpoint executor has no observed exit receipt');
  }
  const resumes = journal.phases.filter((p) => p.phase === 'resume');
  const runs = journal.phases.filter((p) => p.phase === 'run');
  const last = journal.phases[journal.phases.length - 1];
  if (ordinal === 2) {
    const open = input.recoveryWorkerOpen === true;
    const expected = ordinal + (open ? 1 : 0);
    const closedCount = open ? expected - 1 : expected;
    if (journal.phases.length !== expected || journal.phases[0]!.phase !== 'run' || journal.phases.slice(1).some((p) => p.phase !== 'resume')) {
      return refuse('journal-phase-mismatch', 'journal phases do not match the second recovery ordinal');
    }
    if (journal.phases.slice(0, closedCount).some((p) => p.endedAt === undefined)) return refuse('holder-unknown', 'a prior worker phase is not closed');
    if (open && journal.phases[expected - 1]!.endedAt !== undefined) return refuse('journal-phase-mismatch', 'recovery worker phase is not open');
    if (journal.executors.length < closedCount) return refuse('checkpoint-exit-unobserved', 'a prior worker has no observed exit receipt');
    return checkpoint;
  }
  if (runs.length !== 1 || runs[0]!.endedAt === undefined) return refuse('holder-unknown', 'first worker phase is not closed');
  if (input.recoveryWorkerOpen === true) {
    // the recovery worker's own phase is the single open last phase, after the closed first phase
    if (resumes.length !== 1 || last === undefined || last !== resumes[0] || last.endedAt !== undefined || journal.phases[journal.phases.length - 2] !== runs[0]) {
      return refuse('journal-phase-mismatch', 'recovery worker is not the single open phase after the closed first phase');
    }
  } else {
    if (resumes.length > 0) return refuse('recovery-already-attempted', 'a recovery worker already started for this allocation');
    if (last !== runs[0]) return refuse('holder-unknown', 'first worker phase is not the last closed phase');
  }
  return checkpoint;
}

/**
 * Live-holder negative gate: the separate executor is only legitimate while the holder has NO observed exit receipt
 * (its first phase is still open) and the separate executor's own phase is the single open last phase.
 */
export function assertLiveHolderCheckpoint(input: Readonly<{
  manifest: NativeManifest; journal: NativeJournal; selection: Readonly<{ kind: string; id: string }>; checkpoint: NativeCheckpoint; executorId: string;
}>): void {
  const { manifest, journal, selection, checkpoint } = input;
  if (journal.manifestDigest !== manifest.manifestDigest || journal.nonce !== manifest.nonce || journal.sourceSha !== manifest.sourceSha) {
    refuse('journal-mismatch', 'journal does not belong to this manifest');
  }
  if (journal.holderUnknown) refuse('holder-unknown', 'no live-holder probe after an unobserved holder exit');
  if (checkpoint.selection.kind !== selection.kind || checkpoint.selection.id !== selection.id || checkpoint.phase !== 'run') {
    refuse('checkpoint-mismatch', 'live-holder checkpoint selection/phase differs');
  }
  if (checkpoint.executorId === input.executorId) refuse('recovery-executor-not-fresh', 'the live-holder probe needs a different executor');
  if (journal.executors.some((e) => e.executorId === checkpoint.executorId)) {
    refuse('live-holder-has-exit-receipt', 'the holder has an observed exit receipt; this is not a live-holder negative');
  }
  const [first, second, ...rest] = journal.phases;
  if (first === undefined || first.phase !== 'run' || first.endedAt !== undefined || second === undefined || second.phase !== 'resume'
    || second.endedAt !== undefined || rest.length > 0) {
    refuse('journal-phase-mismatch', 'live-holder probe is not the single open phase beside the open holder phase');
  }
}

/** Atomic private journal write: temp + rename, mode 0600, never through a symlink. */
export function writeJournalAtomic(journalPath: string, journal: NativeJournal): void {
  if (!path.isAbsolute(journalPath)) refuse('journal-path-relative', 'journal path must be absolute');
  try {
    if (fs.lstatSync(journalPath).isSymbolicLink()) refuse('journal-symlink', 'journal must not be a symlink');
  } catch (error) {
    if (error instanceof NativeTargetError) throw error;
  }
  const tmp = `${journalPath}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(journal));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, journalPath);
}

// --- Cleanup: a separate, pure authorization guard. It never deletes anything. ---

export const CLEANUP_FORMAT = 'library.native-cleanup.v1' as const;

export type CleanupPlan = Readonly<{
  requiresLiveVerification: true;
  nonce: string;
  manifestDigest: string;
  containerId: string;
  namespace: string;
  namespaceUid: string;
  pvUids: readonly string[];
}>;

/**
 * Exact-target cleanup authorization. Separate from every runner phase; returns only the exact
 * identities an operator may act on after live read-only verification. Executing deletion is a
 * distinct owner operation and is deliberately not implemented here.
 */
export function validateCleanupAuthorization(manifest: NativeManifest, request: unknown): CleanupPlan {
  const o = asRecordCleanup(request);
  assertExactKeys(o, ['format', 'cleanupAuthorizationId', 'manifestDigest', 'nonce', 'sourceSha', 'containerId', 'namespace', 'namespaceUid', 'pvUids'], 'cleanup');
  if (o.format !== CLEANUP_FORMAT) refuse('cleanup-mismatch', 'cleanup format');
  parseNonemptyString(o.cleanupAuthorizationId, 'cleanupAuthorizationId', 256);
  if (o.cleanupAuthorizationId === manifest.authorizationId) {
    refuse('cleanup-mismatch', 'cleanup requires its own authorization, distinct from the run authorization');
  }
  assertNotForbidden(manifest);
  assertNonceBindings(manifest);
  assertDigestMatch(manifest);
  const pvUids = Array.isArray(o.pvUids) ? [...(o.pvUids as unknown[])].map(String).sort() : [];
  const wantPv = manifest.storage.retainedVolumes.map((v) => v.pvUid).sort();
  if (o.manifestDigest !== manifest.manifestDigest || o.nonce !== manifest.nonce || o.sourceSha !== manifest.sourceSha
    || o.containerId !== manifest.postgres.containerId || o.namespace !== manifest.storage.namespace
    || o.namespaceUid !== manifest.storage.namespaceUid || JSON.stringify(pvUids) !== JSON.stringify(wantPv)) {
    refuse('cleanup-mismatch', 'cleanup target differs from the exact original target');
  }
  return Object.freeze({
    requiresLiveVerification: true as const, nonce: manifest.nonce, manifestDigest: manifest.manifestDigest,
    containerId: manifest.postgres.containerId, namespace: manifest.storage.namespace,
    namespaceUid: manifest.storage.namespaceUid, pvUids: Object.freeze(wantPv),
  });
}

function asRecordCleanup(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('cleanup-mismatch', 'cleanup request');
  }
  return value as Record<string, unknown>;
}
