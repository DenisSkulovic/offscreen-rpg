// The composition of each command from the packages it runs, loaded once telemetry has started.
import { createDatabase } from '@offscreen/db';
import { createObjectStorage } from '@offscreen/object-storage';
import { createLogger, type Logger } from '@offscreen/observability';
import {
  createCostChore,
  createPictureChore,
} from '@offscreen/story-play/worker';
import {
  readCostChoreSettings,
  readPictureChoreSettings,
} from '../config/env.rules.js';
import { readDatabaseSettings } from '../roles/story-play-settings.rules.js';
import { createModels } from '../roles/story-play.module.js';
import type { Chore, ChoreName, ChoreWiring } from './chore.types.js';

type Env = Record<string, string | undefined>;
type ChoreLogger = Pick<Logger, 'warn' | 'error'>;

/** A database that cannot be reached fails the run: a pass would take its claim for refused. */
async function openDatabase(env: Env, name: ChoreName, logger: ChoreLogger) {
  const database = createDatabase(
    readDatabaseSettings(env, `worker-${name}`),
    () => {
      logger.error('database connection error');
    },
  );
  try {
    await database.checkConnection();
  } catch (error) {
    await database.close();
    throw error;
  }
  return database;
}

const chores: Record<
  ChoreName,
  (env: Env, logger: ChoreLogger) => Promise<Chore>
> = {
  'reconcile-costs': async (env, logger) => {
    const writers = await createModels(readCostChoreSettings(env));
    const suppliers = Object.values(writers).map((model) => model.charges);
    const database = await openDatabase(env, 'reconcile-costs', logger);
    return {
      pass: createCostChore({ db: database.db, suppliers, logger }),
      close: () => database.close(),
    };
  },
  'clear-pictures': async (env, logger) => {
    const settings = readPictureChoreSettings(env);
    const database = await openDatabase(env, 'clear-pictures', logger);
    const storage = createObjectStorage(settings.objectStorage);
    return {
      pass: createPictureChore({
        db: database.db,
        storage,
        deployment:
          settings.OFFSCREEN_DEPLOYMENT === 'development-poc'
            ? 'development'
            : 'release',
      }),
      close: async () => {
        await database.close();
        storage.destroy();
      },
    };
  },
};

export const choreWiring: ChoreWiring = {
  createLogger: (level) => createLogger({ serviceName: 'game-worker', level }),
  open: (name, env, logger) => chores[name](env, logger),
};
