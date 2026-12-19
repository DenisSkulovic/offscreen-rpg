// W6-11 T01 step 3, database part: the Story Play native fixture (its own database, the exact
// `game_migrate` / `game_runtime` roles, the real migration history). One stack per PostgreSQL instance:
// the fixture refuses an instance that already holds those roles.
import { loadFrom } from './workspace';

export interface StackDatabase {
  /** `game_runtime`: runtime role of the API and Worker. */
  readonly serviceUrl: string;
  /** `game_runtime`: the test process only (session fixture, seeders, readbacks). */
  readonly fixtureUrl: string;
  /** `game_migrate`: the test process only, for the Usage operator commands. */
  readonly migratorUrl: string;
  drop(): Promise<void>;
}

const STORY_PLAY = 'packages/domain/story-play';

export async function createStackDatabase(
  adminUrl: string,
): Promise<StackDatabase> {
  // The fixture reads DB_TEST_ADMIN_URL; the stack passes the admin URL it was given.
  const previous = process.env.DB_TEST_ADMIN_URL;
  process.env.DB_TEST_ADMIN_URL = adminUrl;
  try {
    const fixtures = loadFrom<{
      provision: () => Promise<{
        readonly migratorUrl: string;
        readonly runtimeUrl: string;
        cleanup: () => Promise<void>;
      }>;
    }>(STORY_PLAY, './build/spec/test/fixtures/postgres.js', ['provision']);
    const fixture = await fixtures.provision();
    return {
      migratorUrl: fixture.migratorUrl,
      serviceUrl: fixture.runtimeUrl,
      fixtureUrl: fixture.runtimeUrl,
      drop: fixture.cleanup,
    };
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(process.env, 'DB_TEST_ADMIN_URL');
    } else {
      process.env.DB_TEST_ADMIN_URL = previous;
    }
  }
}
