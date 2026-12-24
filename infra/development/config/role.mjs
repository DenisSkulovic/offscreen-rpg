// Reading and checking one role file.
import { readPrivateRole } from './private-files.mjs';
import {
  FILE_KEYS,
  OPT_IN_KEYS,
  ROLE_FILES,
  STRIPE_KEYS,
} from './role-files.mjs';
import { playConfigured } from './play-files.mjs';
import { DATABASE, readCompose } from './checkout.mjs';
import { SECRET } from './values.mjs';
import { validateRedisRole } from './redis.mjs';
import { validateTemporalRole } from './temporal.mjs';
import { validateObjectsRole } from './objects.mjs';
import { validateObservabilityRole } from './observability.mjs';
import { validatePhoenixRole } from './phoenix.mjs';

/**
 * The opt-in lines of the API and Web roles. `DEV_INSPECTORS` is a comma-separated list of user IDs,
 * checked as packages/domain/story-play/src/inspection/config.ts reads it.
 */
function validateOptIn(root, role, values) {
  const name = ROLE_FILES[role];
  const key = OPT_IN_KEYS[role];
  if (!Object.hasOwn(values, key)) return;
  if (role === 'web') {
    if (values[key] !== '1')
      throw new Error(`${name}: ${key} must be 1 or the line removed`);
    return;
  }
  if (!values[key].split(',').every((id) => id !== '' && id.length <= 256))
    throw new Error(`${name}: ${key} must be comma-separated user IDs`);
  if (!playConfigured(root))
    throw new Error(`${name}: ${key} needs story play to be configured`);
}

/** The values the base roles must carry for this checkout's ports and project. */
function expectedValues(role, { web, api, values }) {
  if (role === 'api')
    return {
      API_HOST: '127.0.0.1',
      API_PORT: String(api),
      APP_ORIGIN: `http://127.0.0.1:${web}`,
      BETTER_AUTH_COOKIE_PREFIX: values.COMPOSE_PROJECT_NAME,
      DB_POOL_MAX: '2',
    };
  if (role === 'migrate')
    return {
      DB_MIGRATE_EXPECTED_DATABASE: DATABASE,
      DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
    };
  if (role === 'web')
    return {
      PORT: String(web),
      API_INTERNAL_URL: `https://127.0.0.1:${api}`,
    };
  return {};
}

/** The database URL of the API or migration role must use its own `.env.postgres` credential. */
function validateDatabaseUrl(root, role, values, pg) {
  const name = ROLE_FILES[role];
  const user = role === 'api' ? 'game_runtime' : 'game_migrate';
  const match =
    /^postgresql:\/\/(game_runtime|game_migrate):([A-Za-z0-9_-]+)@127\.0\.0\.1:([0-9]+)\/game$/.exec(
      values.DATABASE_URL,
    );
  if (!match || match[1] !== user || match[3] !== String(pg))
    throw new Error(`${name}: DATABASE_URL does not match this checkout`);
  const bootstrap = readPrivateRole(root, 'postgres', [FILE_KEYS.postgres]);
  const expected =
    role === 'api'
      ? bootstrap.GAME_RUNTIME_PASSWORD
      : bootstrap.GAME_MIGRATE_PASSWORD;
  if (match[2] !== expected)
    throw new Error(`${name}: credential does not match .env.postgres`);
}

/** The base roles: their fixed values, the auth secret and the database credentials. */
function validateBaseRole(root, role, values, compose) {
  const name = ROLE_FILES[role];
  for (const [key, value] of Object.entries(expectedValues(role, compose))) {
    if (values[key] !== value)
      throw new Error(`${name}: ${key} does not match this checkout`);
  }
  if (role === 'api' && !SECRET.test(values.BETTER_AUTH_SECRET))
    throw new Error(`${name}: BETTER_AUTH_SECRET is malformed`);
  if (role === 'api' || role === 'migrate')
    validateDatabaseUrl(root, role, values, compose.pg);
}

function validatePostgresRole(values) {
  if (
    new Set(Object.values(values)).size !== 3 ||
    !Object.values(values).every((value) => SECRET.test(value))
  ) {
    throw new Error(
      '.env.postgres needs three distinct generated base64url passwords',
    );
  }
}

/** The checks of the optional service or opt-in a role belongs to. */
function validateServiceRole(root, role, values, compose) {
  if (role.startsWith('redis')) validateRedisRole(root, role, values, compose);
  if (role === 'temporalPorts') validateTemporalRole(values, compose);
  if (role === 'objectsPorts') validateObjectsRole(values, compose);
  if (role === 'observabilityPorts') validateObservabilityRole(values, compose);
  if (Object.hasOwn(OPT_IN_KEYS, role)) validateOptIn(root, role, values);
  if (role === 'phoenixPorts') validatePhoenixRole(values, compose);
}

/** The role file's values with exactly its keys, plus the opt-in line where it may carry one. */
function readRoleValues(root, role, compose) {
  if (role === 'compose') return compose.values;
  const keySets = [FILE_KEYS[role]];
  if (Object.hasOwn(OPT_IN_KEYS, role))
    keySets.push([...FILE_KEYS[role], OPT_IN_KEYS[role]]);
  if (role === 'api')
    keySets.push(...keySets.map((keys) => [...keys, ...STRIPE_KEYS]));
  return readPrivateRole(root, role, keySets);
}

/** Read and validate one role file. Error messages carry no values. */
export function readRole(root, role) {
  if (!(role in ROLE_FILES)) throw new Error(`unknown role ${role}`);
  const compose = readCompose(root);
  if (compose.legacy && (role === 'api' || role === 'web'))
    throw new Error(
      `${ROLE_FILES[role]}: the DB-only configuration has no API port; upgrade it manually, then run host-identity`,
    );
  const values = readRoleValues(root, role, compose);
  validateBaseRole(root, role, values, compose);
  validateServiceRole(root, role, values, compose);
  if (role === 'postgres') validatePostgresRole(values);
  return values;
}
