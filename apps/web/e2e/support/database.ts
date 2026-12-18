// W6-11 T01 step 3, database part: reuses the W6-04 T07 native fixtures (bootstrap roles, full migration
// stream through `applyMigrations`, synthetic authority, disposable composition role). One stack per
// PostgreSQL instance: `connectAdmin` refuses an instance that already holds another database or role.
import { loadFrom } from './workspace';

interface Profile {
  urlOf(role: string): string;
  migrate(): Promise<void>;
  grantSynthetic(): Promise<void>;
  cleanup(): Promise<void>;
}
interface Admin {
  readonly client: unknown;
  close(): Promise<void>;
}

export interface StackDatabase {
  /** The composition fixture role: runtime role of the API and Worker. */
  readonly serviceUrl: string;
  /** `game_runtime`: the test process only (session fixture, seeders, readbacks). */
  readonly fixtureUrl: string;
  /** `game_migrate`: the test process only, for the Usage operator commands. */
  readonly migratorUrl: string;
  drop(): Promise<void>;
}

const USAGE = 'packages/commerce/usage';

async function grantRuntime(
  migratorUrl: string,
  adminUrl: string,
  roleUrl: string,
): Promise<void> {
  const { Client } = loadFrom<{
    Client: new (config: { connectionString: string }) => {
      connect(): Promise<void>;
      query(text: string): Promise<unknown>;
      end(): Promise<void>;
    };
  }>(USAGE, 'pg', ['Client']);
  const url = new URL(adminUrl);
  url.pathname = new URL(migratorUrl).pathname;
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(`GRANT game_runtime TO ${new URL(roleUrl).username}`);
  } finally {
    await client.end();
  }
}

export async function createStackDatabase(
  adminUrl: string,
): Promise<StackDatabase> {
  // The usage fixtures read their own variable names. DB_TEST_ADMIN_URL already means "disposable only".
  const names = [
    'USAGE_TEST_DISPOSABLE',
    'USAGE_TEST_ADMIN_URL',
    'USAGE_TEST_PG_MAJOR',
    'DATABASE_URL',
  ];
  const previous = names.map((name) => [name, process.env[name]] as const);
  process.env.USAGE_TEST_DISPOSABLE = '1';
  process.env.USAGE_TEST_ADMIN_URL = adminUrl;
  process.env.USAGE_TEST_PG_MAJOR = '18';
  delete process.env.DATABASE_URL;

  try {
    const postgres = loadFrom<{
      connectAdmin(): Promise<Admin>;
      provision(admin: Admin, kind: 'dev'): Promise<Profile>;
    }>(USAGE, './build/test/fixtures/postgres.js', [
      'connectAdmin',
      'provision',
    ]);
    const authority = loadFrom<{
      createAuthoritySchema(profile: Profile): Promise<void>;
    }>(USAGE, './build/test/fixtures/authority.js', ['createAuthoritySchema']);
    const composition = loadFrom<{
      createCompositionRole(
        profile: Profile,
      ): Promise<{ url: string; drop(client: unknown): Promise<void> }>;
    }>(USAGE, './build/test/fixtures/composition-role.js', [
      'createCompositionRole',
    ]);

    const admin = await postgres.connectAdmin();
    let profile: Profile | undefined;
    let role: { url: string; drop(client: unknown): Promise<void> } | undefined;
    const drop = async () => {
      // The database goes first so the composition role holds no grants when it is dropped.
      await profile?.cleanup();
      await role?.drop(admin.client);
      await admin.close();
    };
    try {
      profile = await postgres.provision(admin, 'dev');
      await profile.migrate();
      await authority.createAuthoritySchema(profile);
      await profile.grantSynthetic();
      role = await composition.createCompositionRole(profile);
      // The composition fixture grants only the Story Play and Usage custody tables its suites touch.
      // The whole stack also needs every ordinary runtime table, so the disposable role inherits them.
      await grantRuntime(profile.urlOf('game_migrate'), adminUrl, role.url);
      return {
        migratorUrl: profile.urlOf('game_migrate'),
        serviceUrl: role.url,
        fixtureUrl: profile.urlOf('game_runtime'),
        drop,
      };
    } catch (error) {
      await drop();
      throw error;
    }
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = value;
      }
    }
  }
}
