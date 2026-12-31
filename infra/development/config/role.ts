// Reading and checking one role file.
import { readPrivateRole } from './key-value-files.ts';
import { ROLE_FILES } from './role-files.ts';
import type { Role, RoleValues } from './role-files.ts';
import { playConfigured } from './play-files.ts';
import { DATABASE, readCompose } from './checkout.ts';
import type { Compose } from './checkout.ts';
import { SECRET } from './values.ts';
import {
  validateRedisPorts,
  validateRedisProbe,
  validateRedisRuntime,
} from './redis.ts';
import {
  validateRabbitmqPorts,
  validateRabbitmqUrl,
  validateRabbitmqDeveloper,
} from './rabbitmq.ts';
import { validateTemporalRole } from './temporal.ts';
import { validateObjectsRole } from './objects.ts';
import { validateObservabilityRole } from './observability.ts';
import { validatePhoenixRole } from './phoenix.ts';

/** The values a base role must carry for this checkout's ports and project. */
function assertExpected(
  name: string,
  values: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): void {
  for (const [key, value] of Object.entries(expected)) {
    if (values[key] !== value) {
      throw new Error(`${name}: ${key} does not match this checkout`);
    }
  }
}

/** The database URL of the API or migration role must use its own `.env.postgres` credential. */
function validateDatabaseUrl(
  root: string,
  role: 'api' | 'migrate',
  url: string,
  pg: number,
): void {
  const name = ROLE_FILES[role];
  const [, user, password, urlPort] =
    /^postgresql:\/\/(game_runtime|game_migrate):([A-Za-z0-9_-]+)@127\.0\.0\.1:([0-9]+)\/game$/.exec(
      url,
    ) ?? [];
  if (
    user !== (role === 'api' ? 'game_runtime' : 'game_migrate') ||
    urlPort !== String(pg)
  ) {
    throw new Error(`${name}: DATABASE_URL does not match this checkout`);
  }
  const bootstrap = readPrivateRole(root, 'postgres');
  const expected =
    role === 'api'
      ? bootstrap.GAME_RUNTIME_PASSWORD
      : bootstrap.GAME_MIGRATE_PASSWORD;
  if (password !== expected) {
    throw new Error(
      `${name}: DATABASE_URL credential does not match .env.postgres`,
    );
  }
}

/**
 * `DEV_INSPECTORS` is a comma-separated list of user IDs, checked as
 * packages/domain/story-play/src/inspection/config.ts reads it.
 */
function validateInspectors(root: string, list: string | undefined): void {
  if (list === undefined) {
    return;
  }
  const name = `${ROLE_FILES.api}: DEV_INSPECTORS`;
  if (!list.split(',').every((id) => id !== '' && id.length <= 256)) {
    throw new Error(`${name} must be comma-separated user IDs`);
  }
  if (!playConfigured(root)) {
    throw new Error(`${name} needs story play to be configured`);
  }
}

function validateApi(
  root: string,
  values: RoleValues<'api'>,
  { web, api, pg, values: base }: Compose,
): void {
  const name = ROLE_FILES.api;
  assertExpected(name, values, {
    API_HOST: '127.0.0.1',
    API_PORT: String(api),
    APP_ORIGIN: `http://127.0.0.1:${String(web)}`,
    BETTER_AUTH_COOKIE_PREFIX: base.COMPOSE_PROJECT_NAME,
    DB_POOL_MAX: '2',
  });
  if (!SECRET.test(values.BETTER_AUTH_SECRET)) {
    throw new Error(`${name}: BETTER_AUTH_SECRET is malformed`);
  }
  validateDatabaseUrl(root, 'api', values.DATABASE_URL, pg);
  validateInspectors(root, values.DEV_INSPECTORS);
}

function validateMigrate(
  root: string,
  values: RoleValues<'migrate'>,
  { pg }: Compose,
): void {
  assertExpected(ROLE_FILES.migrate, values, {
    DB_MIGRATE_EXPECTED_DATABASE: DATABASE,
    DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
  });
  validateDatabaseUrl(root, 'migrate', values.DATABASE_URL, pg);
}

function validateWeb(values: RoleValues<'web'>, { web, api }: Compose): void {
  const name = ROLE_FILES.web;
  assertExpected(name, values, {
    PORT: String(web),
    API_INTERNAL_URL: `https://127.0.0.1:${String(api)}`,
  });
  if ((values.OFFSCREEN_DEV_WORKBENCH ?? '1') !== '1') {
    throw new Error(
      `${name}: OFFSCREEN_DEV_WORKBENCH must be 1 or the line removed`,
    );
  }
}

function validatePostgres(values: RoleValues<'postgres'>): void {
  const name = ROLE_FILES.postgres;
  const entries = Object.entries<string>(values);
  const [malformed] = entries.find(([, value]) => !SECRET.test(value)) ?? [];
  if (malformed !== undefined) {
    throw new Error(
      `${name}: ${malformed} is not a generated base64url password`,
    );
  }
  if (new Set(entries.map(([, value]) => value)).size !== 3) {
    throw new Error(`${name} needs three distinct generated passwords`);
  }
}

/** What each role file must fulfil beyond its keys. */
const VALIDATE: {
  readonly [R in Role]?: (
    values: RoleValues<R>,
    compose: Compose,
    root: string,
  ) => void;
} = {
  postgres: validatePostgres,
  api: (values, compose, root) => {
    validateApi(root, values, compose);
  },
  migrate: (values, compose, root) => {
    validateMigrate(root, values, compose);
  },
  web: validateWeb,
  redisPorts: validateRedisPorts,
  redisProbe: validateRedisProbe,
  redisRuntime: (values, _compose, root) => {
    validateRedisRuntime(root, values);
  },
  rabbitmqPorts: validateRabbitmqPorts,
  rabbitmqApi: (values, _compose, root) => {
    validateRabbitmqUrl(root, 'rabbitmqApi', values);
  },
  rabbitmqBillingWorker: (values, _compose, root) => {
    validateRabbitmqUrl(root, 'rabbitmqBillingWorker', values);
  },
  rabbitmqDeveloper: validateRabbitmqDeveloper,
  temporalPorts: validateTemporalRole,
  objectsPorts: validateObjectsRole,
  observabilityPorts: validateObservabilityRole,
  phoenixPorts: validatePhoenixRole,
};

/** Read and validate one role file. Error messages carry no values. */
export function readRole<R extends Role>(root: string, role: R): RoleValues<R> {
  const compose = readCompose(root);
  if (compose.legacy && (role === 'api' || role === 'web')) {
    throw new Error(
      `${ROLE_FILES[role]}: the DB-only configuration has no API port; upgrade it manually, then run host-identity`,
    );
  }
  const values = readPrivateRole(root, role);
  VALIDATE[role]?.(values, compose, root);
  return values;
}
