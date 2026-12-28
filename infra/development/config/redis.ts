// The optional Redis service: setup, ACL and validation.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import process from 'node:process';
import { SECRET, port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { Role, RoleValues } from './role-files.ts';
import { RUNTIME_DIR } from '../host-identity.ts';
import { readPrivateRole, serialize } from './key-value-files.ts';
import { exists, ownDirectory, writeExclusive } from './private-files.ts';
import { assertOwnProject, isBasePort } from './checkout.ts';
import type { Compose } from './checkout.ts';

const REDIS_DIR = 'redis';

const REDIS_ACL = 'users.acl';

const REDIS_ROLES = [
  'redisPorts',
  'redisProbe',
  'redisRuntime',
] as const satisfies Role[];

const REDIS_CACHE_GRANTS =
  '~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe +psubscribe +punsubscribe +multi +exec +incr +pexpire +pttl';

const REDIS_PROBE_GRANTS = '-@all +ping';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** The generated hashes-only ACL; the only place the allowlist is spelled out. */
function redisAcl(runtimePassword: string, probePassword: string): string {
  return [
    'user default off',
    `user cache on #${sha256(runtimePassword)} ${REDIS_CACHE_GRANTS}`,
    `user probe on #${sha256(probePassword)} ${REDIS_PROBE_GRANTS}`,
    '',
  ].join('\n');
}

/** Creates the ACL's private directory; refuses when any file of the service is there already. */
function createRedisDir(root: string): string {
  const runtimeDir = join(root, RUNTIME_DIR);
  const redisDir = join(runtimeDir, REDIS_DIR);
  for (const target of [
    ...REDIS_ROLES.map((role) => join(root, ROLE_FILES[role])),
    redisDir,
  ]) {
    if (exists(target)) {
      throw new Error(
        `${target} already exists; setup never overwrites or adopts redis state`,
      );
    }
  }
  if (!exists(runtimeDir)) {
    mkdirSync(runtimeDir, { mode: 0o700 });
  }
  ownDirectory(runtimeDir, RUNTIME_DIR);
  mkdirSync(redisDir, { mode: 0o700 });
  chmodSync(redisDir, 0o700);
  return redisDir;
}

/** Redis setup, once its base configuration is read. */
export function setupRedis(
  root: string,
  compose: Compose,
  requested: string | undefined,
): string {
  const redisPort = port(requested, 'redis port');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (isBasePort(compose, redisPort)) {
    throw new Error('redis port must differ from the base ports');
  }
  if (
    otherOptionalPorts(root, project, ROLE_FILES.redisPorts).includes(redisPort)
  ) {
    throw new Error('redis port must differ from other optional ports');
  }
  const redisDir = createRedisDir(root);
  const probe = secret();
  const runtime = secret();
  writeExclusive(join(redisDir, REDIS_ACL), redisAcl(runtime, probe), 0o444);
  writeExclusive(
    join(root, ROLE_FILES.redisProbe),
    serialize({ REDISCLI_AUTH: probe }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisRuntime),
    serialize({
      CACHE_REDIS_URL: `redis://cache:${runtime}@127.0.0.1:${String(redisPort)}`,
    }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisPorts),
    serialize({ COMPOSE_PROJECT_NAME: project, REDIS_PORT: redisPort }),
    0o600,
  );
  return project;
}

export function validateRedisPorts(
  values: RoleValues<'redisPorts'>,
  compose: Compose,
): void {
  const name = ROLE_FILES.redisPorts;
  assertOwnProject(name, values, compose);
  if (isBasePort(compose, port(values.REDIS_PORT, `${name}: REDIS_PORT`))) {
    throw new Error(`${name}: REDIS_PORT collides with a base port`);
  }
}

export function validateRedisProbe(values: RoleValues<'redisProbe'>): void {
  if (!SECRET.test(values.REDISCLI_AUTH)) {
    throw new Error(`${ROLE_FILES.redisProbe}: REDISCLI_AUTH is malformed`);
  }
}

/** The runtime URL must use the configured port and a credential other than the probe's. */
export function validateRedisRuntime(
  root: string,
  values: RoleValues<'redisRuntime'>,
): void {
  const name = ROLE_FILES.redisRuntime;
  const match =
    /^redis:\/\/cache:([A-Za-z0-9_-]{43})@127\.0\.0\.1:([0-9]+)$/.exec(
      values.CACHE_REDIS_URL,
    );
  if (match?.[2] !== readPrivateRole(root, 'redisPorts').REDIS_PORT) {
    throw new Error(`${name}: CACHE_REDIS_URL does not match this checkout`);
  }
  if (match[1] === readPrivateRole(root, 'redisProbe').REDISCLI_AUTH) {
    throw new Error(`${name}: credentials must be independent`);
  }
}

/** The opened ACL must be this user's regular file of mode 0444. */
function assertAclFile(fd: number): Stats {
  const stat = fstatSync(fd);
  if (!stat.isFile()) {
    throw new Error('redis users.acl must be a regular file');
  }
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) {
    throw new Error('redis users.acl must be owned by this user');
  }
  if ((stat.mode & 0o777) !== 0o444) {
    throw new Error('redis users.acl must have mode 0444');
  }
  return stat;
}

/** Validate the private redis directory and ACL file against the two role passwords; no values in errors. */
function validateRedisAcl(root: string, expected: string): void {
  const dir = join(root, RUNTIME_DIR, REDIS_DIR);
  ownDirectory(join(root, RUNTIME_DIR), RUNTIME_DIR);
  if ((ownDirectory(dir, 'redis runtime directory').mode & 0o777) !== 0o700) {
    throw new Error('redis runtime directory must have mode 0700');
  }
  let fd: number;
  try {
    fd = openSync(
      join(dir, REDIS_ACL),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    throw new Error('redis users.acl must be a readable regular file');
  }
  try {
    // The size first, so a large file is never read.
    if (
      assertAclFile(fd).size !== Buffer.byteLength(expected) ||
      readFileSync(fd, 'utf8') !== expected
    ) {
      throw new Error('redis users.acl does not match the role files');
    }
  } finally {
    closeSync(fd);
  }
}

/** The ACL must fit both role passwords. */
export function admitRedis(root: string): void {
  const probe = readPrivateRole(root, 'redisProbe').REDISCLI_AUTH;
  const url = readPrivateRole(root, 'redisRuntime').CACHE_REDIS_URL;
  const runtime = /^redis:\/\/cache:([^@]*)@/.exec(url)?.[1] ?? '';
  validateRedisAcl(root, redisAcl(runtime, probe));
}

/** A Redis port another optional service holds refuses admission. */
export function admitRedisPort(
  root: string,
  values: RoleValues<'redisPorts'>,
): void {
  if (
    otherOptionalPorts(
      root,
      values.COMPOSE_PROJECT_NAME,
      ROLE_FILES.redisPorts,
    ).includes(Number(values.REDIS_PORT))
  ) {
    throw new Error('redis port collides with another optional port');
  }
}
