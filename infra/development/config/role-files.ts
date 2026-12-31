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
  rabbitmqPorts: '.env.rabbitmq.ports',
  rabbitmqApi: '.env.rabbitmq.api',
  rabbitmqBillingWorker: '.env.rabbitmq.billing-worker',
  rabbitmqDeveloper: '.env.rabbitmq.developer',
  temporalPorts: '.env.temporal.ports',
  objectsPorts: '.env.objects.ports',
  observabilityPorts: '.env.observability.ports',
  phoenixPorts: '.env.phoenix.ports',
} as const;

export type Role = keyof typeof ROLE_FILES;

export const isRole = (name: string): name is Role =>
  Object.hasOwn(ROLE_FILES, name);

const REQUIRED_KEYS = {
  compose: [
    'COMPOSE_PROJECT_NAME',
    'DOCKER_CONTEXT',
    'WEB_PORT',
    'POSTGRES_PORT',
  ],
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
  rabbitmqPorts: [
    'COMPOSE_PROJECT_NAME',
    'RABBITMQ_PORT',
    'RABBITMQ_MANAGEMENT_PORT',
  ],
  rabbitmqApi: ['RABBITMQ_URL'],
  rabbitmqBillingWorker: ['RABBITMQ_URL'],
  rabbitmqDeveloper: ['RABBITMQ_DEVELOPER_PASSWORD'],
  temporalPorts: ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  objectsPorts: ['COMPOSE_PROJECT_NAME', 'OBJECT_STORAGE_PORT'],
  observabilityPorts: ['COMPOSE_PROJECT_NAME', 'OTLP_PORT', 'GRAFANA_PORT'],
  phoenixPorts: ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
} as const satisfies Record<Role, readonly string[]>;

type RoleKeys = { [R in Role]: (typeof REQUIRED_KEYS)[R][number] };

/** The keys a role file must carry. */
export const FILE_KEYS: { readonly [R in Role]: readonly RoleKeys[R][] } =
  REQUIRED_KEYS;

/** What a private file held: each key it must carry, and possibly an optional one. */
export type FileValues<K extends string> = Readonly<
  Record<K, string> & Record<string, string>
>;

export type RoleValues<R extends Role> = FileValues<RoleKeys[R]>;

/** Billing's test-mode settings in the API role file: all three lines or none. Billing judges the values. */
const STRIPE_KEYS = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_MEMBERSHIP_PRICE_ID',
];

/** Lines a role file may carry besides, each group whole or not at all. */
export const OPTIONAL_KEYS: Readonly<
  Partial<Record<Role, readonly (readonly string[])[]>>
> = {
  // Absent from the DB-only shape of the first checkouts.
  compose: [['API_PORT']],
  // The developer inspection opt-in is one line, added by hand.
  api: [['DEV_INSPECTORS'], STRIPE_KEYS],
  web: [['OFFSCREEN_DEV_WORKBENCH']],
};

/** The only keys a private file may leave empty. */
export const EMPTY_ALLOWED = new Set([
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  ...STRIPE_KEYS,
]);
