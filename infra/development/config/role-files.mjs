// The role files of a checkout and the exact keys each may carry.

export const ROLE_FILES = {
  compose: '.env.compose',
  postgres: '.env.postgres',
  api: '.env.api',
  migrate: '.env.migrate',
  web: '.env.web',
  redisPorts: '.env.redis.ports',
  redisProbe: '.env.redis.probe',
  redisRuntime: '.env.redis.runtime',
  temporalPorts: '.env.temporal.ports',
  objectsPorts: '.env.objects.ports',
  observabilityPorts: '.env.observability.ports',
  phoenixPorts: '.env.phoenix.ports',
};

export const COMPOSE_KEYS = [
  'COMPOSE_PROJECT_NAME',
  'DOCKER_CONTEXT',
  'WEB_PORT',
  'API_PORT',
  'POSTGRES_PORT',
];

export const FILE_KEYS = {
  compose: COMPOSE_KEYS,
  postgres: [
    'POSTGRES_PASSWORD',
    'GAME_MIGRATE_PASSWORD',
    'GAME_RUNTIME_PASSWORD',
  ],
  api: [
    'API_HOST',
    'API_PORT',
    'DATABASE_URL',
    'DB_POOL_MAX',
    'APP_ORIGIN',
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_COOKIE_PREFIX',
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
  ],
  migrate: [
    'DATABASE_URL',
    'DB_MIGRATE_EXPECTED_DATABASE',
    'DB_MIGRATE_EXPECTED_ROLE',
  ],
  web: ['PORT', 'API_INTERNAL_URL'],
  redisPorts: ['COMPOSE_PROJECT_NAME', 'REDIS_PORT'],
  redisProbe: ['REDISCLI_AUTH'],
  redisRuntime: ['CACHE_REDIS_URL'],
  temporalPorts: ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  objectsPorts: ['COMPOSE_PROJECT_NAME', 'OBJECT_STORAGE_PORT'],
  observabilityPorts: ['COMPOSE_PROJECT_NAME', 'OTLP_PORT', 'GRAFANA_PORT'],
  phoenixPorts: ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
};

/** Developer inspection opt-in: the one extra line a role file may carry, added by hand. */
export const OPT_IN_KEYS = {
  api: 'DEV_INSPECTORS',
  web: 'OFFSCREEN_DEV_WORKBENCH',
};

/** Billing's test-mode settings in the API role file: all three lines or none. Billing judges the values. */
export const STRIPE_KEYS = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_MEMBERSHIP_PRICE_ID',
];

/** The only keys a private file may leave empty. */
export const EMPTY_ALLOWED = new Set([
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  ...STRIPE_KEYS,
]);
