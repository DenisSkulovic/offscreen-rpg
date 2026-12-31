// The optional Redis service: setup, ACL and validation.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { SECRET, port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { Role, RoleValues } from './role-files.ts';
import { readPrivateRole, serialize } from './key-value-files.ts';
import {
  assertGeneratedFile,
  createServiceDirectory,
  writeExclusive,
} from './private-files.ts';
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
  const redisDir = createServiceDirectory(
    root,
    REDIS_DIR,
    REDIS_ROLES.map((role) => ROLE_FILES[role]),
  );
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

/** The ACL must fit both role passwords. */
export function admitRedis(root: string): void {
  const probe = readPrivateRole(root, 'redisProbe').REDISCLI_AUTH;
  const url = readPrivateRole(root, 'redisRuntime').CACHE_REDIS_URL;
  const runtime = /^redis:\/\/cache:([^@]*)@/.exec(url)?.[1] ?? '';
  assertGeneratedFile(root, REDIS_DIR, REDIS_ACL, redisAcl(runtime, probe));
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
