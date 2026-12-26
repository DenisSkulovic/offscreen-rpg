/** Who connects: the application, the migrator that owns its tables, or the server's superuser. */
export type TestLogin = 'runtime' | 'owner' | 'admin';
export type LoginUrls = Readonly<Record<TestLogin, string>>;

export const MIGRATOR = 'game_migrate';
export const RUNTIME = 'game_runtime';
/** The shared roles exist only on a disposable server of this machine. */
export const PASSWORD = 'disposable';

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
export const START =
  'Start the disposable services: eval "$(scripts/test-services.sh start)"';

/** The superuser URL of the disposable server, or a refusal that never shows the value. */
export function readServerUrl(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const value = env.DB_TEST_ADMIN_URL;
  if (value === undefined || value === '') {
    throw new Error(`DB_TEST_ADMIN_URL is not set. ${START}`);
  }
  const url = URL.parse(value);
  // A parameter such as `host` would send the driver elsewhere.
  if (url === null || !LOOPBACK.includes(url.hostname) || url.search !== '') {
    throw new Error(
      'DB_TEST_ADMIN_URL must name a disposable server on this machine, without parameters',
    );
  }
  return value;
}

/** The folder of migrations that test databases are made from, or a refusal. */
export function readHistoryFolder(
  env: Readonly<Record<string, string | undefined>>,
): string {
  const value = env.DB_TEST_MIGRATIONS;
  if (value === undefined || value === '') {
    throw new Error(`DB_TEST_MIGRATIONS is not set. ${START}`);
  }
  return value;
}

/** The URL of each login on `database`. */
export function toLoginUrls(serverUrl: string, database: string): LoginUrls {
  const url = new URL(serverUrl);
  url.pathname = `/${database}`;
  const admin = url.href;
  url.password = PASSWORD;
  url.username = RUNTIME;
  const runtime = url.href;
  url.username = MIGRATOR;
  return { runtime, owner: url.href, admin };
}
