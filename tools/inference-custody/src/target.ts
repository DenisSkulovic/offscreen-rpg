import { constants, closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';

import { createDatabase, type Database, type DatabaseConfig } from '@offscreen/db';
import type {
  ProtectedTargetIdentity,
  RouteAuthority,
} from '@offscreen/usage-custody';
import { z } from 'zod';

const MAX_TARGET_BYTES = 16 * 1024;
const OPERATOR_ROLE = 'if_e1_operator' as const;
const RUNTIME_ROLE = 'if_e1_runtime' as const;
const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
const RESERVED_DATABASES = new Set(['postgres', 'template0', 'template1']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1']);
const EXPLICIT_PASSWORD_AUTHORITY = /^postgres(?:ql)?:\/\/[^:@/]+:[^@]*@/i;

const AMBIENT_PG_KEYS = [
  'PGOPTIONS',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGSSLMODE',
] as const;

const AMBIENT_CREDENTIAL_KEYS = ['DATABASE_URL'] as const;

const metricVectorSchema = z
  .object({
    requests: z.string().regex(/^(0|[1-9][0-9]*)$/),
    input_tokens: z.string().regex(/^(0|[1-9][0-9]*)$/),
    generated_tokens: z.string().regex(/^(0|[1-9][0-9]*)$/),
    microusd: z.string().regex(/^(0|[1-9][0-9]*)$/),
    background_jobs: z.string().regex(/^(0|[1-9][0-9]*)$/),
  })
  .strict();

const routeAuthoritySchema = z
  .object({
    routeId: z.string().regex(/^[a-z0-9][a-z0-9._:-]{0,99}$/),
    routeRevision: z.number().int().min(1).max(1_000_000),
    priceVersion: z.string().min(1).max(64),
    routeHash: z.string().regex(/^[a-f0-9]{64}$/),
    executionPolicyDigest: z.string().regex(/^[a-f0-9]{64}$/),
    sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
    model: z.string().min(1).max(200),
    provider: z.string().min(1).max(200),
    issuer: z.string().min(1).max(200),
    perAttempt: metricVectorSchema,
    recipeEnvelopes: z
      .object({
        'direct.v1': metricVectorSchema,
        'read-then-result.v1': metricVectorSchema,
      })
      .strict(),
    maxWireBytes: z.number().int().min(1).max(1_000_000),
    validUntilMs: z.number().int().min(1),
  })
  .strict();

const protectedTargetFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    operatorConnectionUrl: z.string().min(1),
    databaseOid: z.number().int().min(1).max(4_294_967_295),
    runtimeRole: z.literal(RUNTIME_ROLE),
    grantIssuerId: z.string().min(1).max(200),
    namespaceName: z.string().min(1).max(256),
    namespaceId: z.uuid(),
    route: routeAuthoritySchema,
  })
  .strict();

export class TargetParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TargetParseError';
  }
}

export type ParsedLoopbackConnection = Readonly<{
  host: '127.0.0.1' | '::1';
  port: number;
  database: string;
  role: typeof OPERATOR_ROLE;
  password: string;
}>;

export type ParsedOperatorTarget = Readonly<{
  identity: ProtectedTargetIdentity;
  route: RouteAuthority;
  connection: ParsedLoopbackConnection;
  connectionString: string;
}>;

function rejectAmbientTargetEnv(env: Record<string, string | undefined>): void {
  for (const key of [...AMBIENT_PG_KEYS, ...AMBIENT_CREDENTIAL_KEYS]) {
    const value = env[key];
    if (value !== undefined && value.trim().length > 0) {
      throw new TargetParseError(`ambient PostgreSQL env refused: ${key}`);
    }
  }
}

function assertPrivateAbsolutePath(
  filePath: string,
  uid: number | undefined,
): void {
  if (typeof filePath !== 'string' || !isAbsolute(filePath) || filePath.includes('\0')) {
    throw new TargetParseError('protected target path must be an absolute path');
  }

  const parent = dirname(filePath);
  let parentStat;
  try {
    parentStat = lstatSync(parent);
  } catch {
    throw new TargetParseError('protected target parent directory is missing');
  }
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new TargetParseError('protected target parent is not a directory');
  }
  if (uid !== undefined && parentStat.uid !== uid) {
    throw new TargetParseError('protected target parent is not owned by the operator uid');
  }
  if ((parentStat.mode & 0o077) !== 0) {
    throw new TargetParseError('protected target parent directory is not private');
  }
}

function readPrivateTargetFile(
  filePath: string,
  uid: number | undefined,
): string {
  assertPrivateAbsolutePath(filePath, uid);

  let linkStat;
  try {
    linkStat = lstatSync(filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new TargetParseError('protected target file does not exist');
    }
    throw new TargetParseError('protected target file is not readable');
  }
  if (linkStat.isSymbolicLink()) {
    throw new TargetParseError('protected target file symlink refused');
  }

  const noFollow = constants.O_NOFOLLOW;
  const openFlags =
    typeof noFollow === 'number'
      ? constants.O_RDONLY | noFollow
      : constants.O_RDONLY;
  let fd: number | undefined;
  try {
    fd = openSync(filePath, openFlags);
  } catch {
    throw new TargetParseError('protected target file could not be opened');
  }

  try {
    const fileStat = fstatSync(fd);
    if (!fileStat.isFile()) {
      throw new TargetParseError('protected target path is not a regular file');
    }
    if (uid !== undefined && fileStat.uid !== uid) {
      throw new TargetParseError('protected target file is not owned by the operator uid');
    }
    if ((fileStat.mode & 0o077) !== 0) {
      throw new TargetParseError('protected target file permissions are not private');
    }
    if (fileStat.size > MAX_TARGET_BYTES) {
      throw new TargetParseError('protected target file exceeds size limit');
    }

    const buffer = Buffer.alloc(fileStat.size);
    let offset = 0;
    while (offset < fileStat.size) {
      const bytesRead = readSync(fd, buffer, offset, fileStat.size - offset, offset);
      if (bytesRead === 0) {
        throw new TargetParseError('protected target file read was truncated');
      }
      offset += bytesRead;
    }
    return buffer.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

function normalizeLoopbackHost(hostname: string): '127.0.0.1' | '::1' | null {
  if (hostname === '127.0.0.1') {
    return '127.0.0.1';
  }
  if (hostname === '::1' || hostname === '[::1]') {
    return '::1';
  }
  return null;
}

function requireLoopbackHost(hostname: string): '127.0.0.1' | '::1' {
  if (hostname.includes(',') || hostname.includes('/')) {
    throw new TargetParseError('multi-host or socket PostgreSQL URL refused');
  }
  const normalized = normalizeLoopbackHost(hostname);
  if (normalized === null || !LOOPBACK_HOSTS.has(normalized)) {
    throw new TargetParseError(
      'operator connection URL must use literal loopback host 127.0.0.1 or ::1',
    );
  }
  return normalized;
}

function requireIdentifier(value: string, field: string): string {
  if (value.length === 0) {
    throw new TargetParseError(`${field} must be a non-empty identifier`);
  }
  if (!IDENTIFIER.test(value)) {
    throw new TargetParseError(`invalid ${field} identifier`);
  }
  return value;
}

function parseDatabasePath(pathname: string): string {
  if (!pathname.startsWith('/') || pathname.length < 2) {
    throw new TargetParseError(
      'operator connection URL must include an explicit database name',
    );
  }
  const raw = pathname.slice(1);
  if (raw.includes('/')) {
    throw new TargetParseError('operator connection URL must name exactly one database');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new TargetParseError('invalid database name encoding');
  }
  return requireIdentifier(decoded, 'database');
}

function requireExplicitPassword(rawUrl: string): void {
  if (!EXPLICIT_PASSWORD_AUTHORITY.test(rawUrl)) {
    throw new TargetParseError(
      'operator connection URL must include an explicit password component',
    );
  }
}

function parseOperatorConnectionUrl(rawUrl: string): ParsedLoopbackConnection {
  requireExplicitPassword(rawUrl);

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new TargetParseError('operator connection URL is not a valid URL');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new TargetParseError(
      'operator connection URL must use postgres or postgresql scheme',
    );
  }

  if (url.search.length > 0 || url.hash.length > 0) {
    throw new TargetParseError(
      'operator connection URL must not include query or fragment',
    );
  }

  const host = requireLoopbackHost(url.hostname);

  const portText = url.port;
  if (portText.length === 0) {
    throw new TargetParseError(
      'operator connection URL must include an explicit numeric port',
    );
  }
  const port = Number(portText);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new TargetParseError('operator connection URL port must be a nonzero integer');
  }

  let role: string;
  try {
    role = decodeURIComponent(url.username);
  } catch {
    throw new TargetParseError('invalid role encoding');
  }
  role = requireIdentifier(role, 'role');
  if (role !== OPERATOR_ROLE) {
    throw new TargetParseError(`operator connection URL role must be ${OPERATOR_ROLE}`);
  }

  let password: string;
  try {
    password = decodeURIComponent(url.password);
  } catch {
    throw new TargetParseError('invalid password encoding');
  }

  const database = parseDatabasePath(url.pathname);
  if (RESERVED_DATABASES.has(database)) {
    throw new TargetParseError('reserved PostgreSQL database name refused');
  }

  return Object.freeze({
    host,
    port,
    database,
    role: OPERATOR_ROLE,
    password,
  });
}

function buildConnectionString(connection: ParsedLoopbackConnection): string {
  const user = encodeURIComponent(connection.role);
  const password = encodeURIComponent(connection.password);
  const host =
    connection.host === '::1' ? `[${connection.host}]` : connection.host;
  return `postgresql://${user}:${password}@${host}:${connection.port}/${connection.database}`;
}

function toProtectedTargetIdentity(
  file: z.infer<typeof protectedTargetFileSchema>,
  connection: ParsedLoopbackConnection,
): ProtectedTargetIdentity {
  return Object.freeze({
    databaseName: connection.database,
    databaseOid: file.databaseOid,
    runtimeRole: file.runtimeRole,
    operatorRole: OPERATOR_ROLE,
    grantIssuerId: file.grantIssuerId,
    namespaceName: file.namespaceName,
    namespaceId: file.namespaceId,
  });
}

export type ParseProtectedTargetOptions = Readonly<{
  uid?: number;
}>;

export function parseProtectedTargetFile(
  filePath: string,
  env: Record<string, string | undefined> = process.env,
  options: ParseProtectedTargetOptions = {},
): ParsedOperatorTarget {
  rejectAmbientTargetEnv(env);

  const text = readPrivateTargetFile(filePath, options.uid);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new TargetParseError('protected target file is not valid JSON');
  }

  const parsed = protectedTargetFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new TargetParseError('protected target file has invalid shape');
  }

  const connection = parseOperatorConnectionUrl(parsed.data.operatorConnectionUrl);
  const identity = toProtectedTargetIdentity(parsed.data, connection);

  return Object.freeze({
    identity,
    route: Object.freeze({
      ...parsed.data.route,
      perAttempt: Object.freeze({ ...parsed.data.route.perAttempt }),
      recipeEnvelopes: Object.freeze({
        'direct.v1': Object.freeze({
          ...parsed.data.route.recipeEnvelopes['direct.v1'],
        }),
        'read-then-result.v1': Object.freeze({
          ...parsed.data.route.recipeEnvelopes['read-then-result.v1'],
        }),
      }),
    }),
    connection,
    connectionString: buildConnectionString(connection),
  });
}

export function createOperatorDatabaseFactory(
  target: ParsedOperatorTarget,
  onBackgroundError: (error: Error) => void,
): () => Database {
  const config: DatabaseConfig = Object.freeze({
    connectionString: target.connectionString,
    max: 2,
    connectionTimeoutMillis: 1000,
    statement_timeout: 5000,
    idle_in_transaction_session_timeout: 5000,
    idleTimeoutMillis: 30000,
    managed: Object.freeze({
      queueLimit: 1,
      acquireTimeoutMs: 1000,
    }),
  });

  return () => createDatabase(config, onBackgroundError);
}