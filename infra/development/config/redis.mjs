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
  readSync,
} from 'node:fs';
import process from 'node:process';
import { SECRET, port, secret } from './values.mjs';
import { otherOptionalPorts } from './optional-ports.mjs';
import { FILE_KEYS, ROLE_FILES } from './role-files.mjs';
import { RUNTIME_DIR } from '../host-identity.mjs';
import {
  exists,
  privateDir,
  serialize,
  writeExclusive,
  readPrivateRole,
} from './private-files.mjs';
import { readCompose } from './checkout.mjs';

const REDIS_DIR = 'redis';

const REDIS_ACL = 'users.acl';

const REDIS_CACHE_GRANTS =
  '~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe +psubscribe +punsubscribe +multi +exec +incr +pexpire +pttl';

const REDIS_PROBE_GRANTS = '-@all +ping';

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** The generated hashes-only ACL; the only place the allowlist is spelled out. */
function redisAcl(runtimePassword, probePassword) {
  return [
    'user default off',
    `user cache on #${sha256(runtimePassword)} ${REDIS_CACHE_GRANTS}`,
    `user probe on #${sha256(probePassword)} ${REDIS_PROBE_GRANTS}`,
    '',
  ].join('\n');
}

/** Redis setup, once its base configuration is read. */
export function setupRedis(root, compose, requested) {
  const redisPort = port(requested, 'redis port');
  if ([compose.web, compose.api, compose.pg].includes(redisPort))
    throw new Error('redis port must differ from the base ports');
  if (
    otherOptionalPorts(
      root,
      compose.values.COMPOSE_PROJECT_NAME,
      ROLE_FILES.redisPorts,
    ).includes(redisPort)
  )
    throw new Error('redis port must differ from other optional ports');
  const roles = ['redisPorts', 'redisProbe', 'redisRuntime'];
  const runtimeDir = join(root, RUNTIME_DIR);
  const redisDir = join(runtimeDir, REDIS_DIR);
  for (const target of [
    ...roles.map((role) => join(root, ROLE_FILES[role])),
    redisDir,
  ]) {
    if (exists(target))
      throw new Error(
        `${target} already exists; setup never overwrites or adopts redis state`,
      );
  }
  if (!exists(runtimeDir)) mkdirSync(runtimeDir, { mode: 0o700 });
  privateDir(runtimeDir, RUNTIME_DIR);
  const probe = secret();
  const runtime = secret();
  mkdirSync(redisDir, { mode: 0o700 });
  chmodSync(redisDir, 0o700);
  writeExclusive(join(redisDir, REDIS_ACL), redisAcl(runtime, probe), 0o444);
  writeExclusive(
    join(root, ROLE_FILES.redisProbe),
    serialize({ REDISCLI_AUTH: probe }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisRuntime),
    serialize({
      CACHE_REDIS_URL: `redis://cache:${runtime}@127.0.0.1:${redisPort}`,
    }),
    0o600,
  );
  writeExclusive(
    join(root, ROLE_FILES.redisPorts),
    serialize({
      COMPOSE_PROJECT_NAME: compose.values.COMPOSE_PROJECT_NAME,
      REDIS_PORT: redisPort,
    }),
    0o600,
  );
  return compose.values.COMPOSE_PROJECT_NAME;
}

function validateRedisPorts(values, compose) {
  const name = ROLE_FILES.redisPorts;
  if (values.COMPOSE_PROJECT_NAME !== compose.values.COMPOSE_PROJECT_NAME)
    throw new Error(
      `${name}: COMPOSE_PROJECT_NAME does not match this checkout`,
    );
  const redisPort = port(values.REDIS_PORT, 'REDIS_PORT');
  if ([compose.web, compose.api, compose.pg].includes(redisPort))
    throw new Error(`${name}: REDIS_PORT collides with a base port`);
}

/** The runtime URL must use the configured port and a credential other than the probe's. */
function validateRedisRuntime(root, values) {
  const name = ROLE_FILES.redisRuntime;
  const match =
    /^redis:\/\/cache:([A-Za-z0-9_-]{43})@127\.0\.0\.1:([0-9]+)$/.exec(
      values.CACHE_REDIS_URL,
    );
  const ports = readPrivateRole(root, 'redisPorts', [FILE_KEYS.redisPorts]);
  if (!match || match[2] !== ports.REDIS_PORT)
    throw new Error(`${name}: CACHE_REDIS_URL does not match this checkout`);
  const probe = readPrivateRole(root, 'redisProbe', [FILE_KEYS.redisProbe]);
  if (match[1] === probe.REDISCLI_AUTH)
    throw new Error(`${name}: credentials must be independent`);
}

/** Redis role shape; cross-role password checks use only the sibling role files. */
export function validateRedisRole(root, role, values, compose) {
  if (role === 'redisPorts') return validateRedisPorts(values, compose);
  if (role === 'redisProbe') {
    if (!SECRET.test(values.REDISCLI_AUTH))
      throw new Error(`${ROLE_FILES[role]}: REDISCLI_AUTH is malformed`);
    return;
  }
  validateRedisRuntime(root, values);
}

/** The opened ACL must be this user's regular file of mode 0444. */
function assertAclFile(fd) {
  const stat = fstatSync(fd);
  if (!stat.isFile()) throw new Error('redis users.acl must be a regular file');
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    throw new Error('redis users.acl must be owned by this user');
  if ((stat.mode & 0o777) !== 0o444)
    throw new Error('redis users.acl must have mode 0444');
  return stat;
}

/** Validate the private redis directory and ACL file against the two role passwords; no values in errors. */
function validateRedisAcl(root, runtimePassword, probePassword) {
  const dir = join(root, RUNTIME_DIR, REDIS_DIR);
  privateDir(join(root, RUNTIME_DIR), RUNTIME_DIR);
  if ((privateDir(dir, 'redis runtime directory').mode & 0o777) !== 0o700)
    throw new Error('redis runtime directory must have mode 0700');
  let fd;
  try {
    fd = openSync(
      join(dir, REDIS_ACL),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    throw new Error('redis users.acl must be a readable regular file');
  }
  try {
    const stat = assertAclFile(fd);
    const expected = redisAcl(runtimePassword, probePassword);
    if (stat.size !== Buffer.byteLength(expected))
      throw new Error('redis users.acl does not match the role files');
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (buffer.toString('utf8') !== expected)
      throw new Error('redis users.acl does not match the role files');
  } finally {
    closeSync(fd);
  }
}

/** The ACL must fit both role passwords; admission also refuses a port another service holds. */
export function admitRedis(root, role, values, admit) {
  const probe = readPrivateRole(root, 'redisProbe', [FILE_KEYS.redisProbe]);
  const url = readPrivateRole(root, 'redisRuntime', [FILE_KEYS.redisRuntime]);
  validateRedisAcl(
    root,
    /^redis:\/\/cache:([^@]*)@/.exec(url.CACHE_REDIS_URL)?.[1] ?? '',
    probe.REDISCLI_AUTH,
  );
  if (admit && role === 'redisPorts') {
    const compose = readCompose(root);
    if (
      otherOptionalPorts(
        root,
        compose.values.COMPOSE_PROJECT_NAME,
        ROLE_FILES.redisPorts,
      ).includes(Number(values.REDIS_PORT))
    )
      throw new Error('redis port collides with another optional port');
  }
}
