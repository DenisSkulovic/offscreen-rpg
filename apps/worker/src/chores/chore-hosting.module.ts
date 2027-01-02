// The composition of each command from the packages it runs, loaded once telemetry has started.
import { createAccountErasureServices } from '@offscreen/account-erasure';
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
import { readDatabaseSettings } from '../roles/database-settings.rules.js';
import { createModels } from '../roles/story-play.module.js';
import type { Chore, ChoreName, ChoreWiring } from './chore.types.js';
import { toErasureChoreReport } from './erasure-report.mapper.js';

type Env = Record<string, string | undefined>;
type ChoreLogger = Pick<Logger, 'info' | 'warn' | 'error'>;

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
    const correctCosts = createCostChore({
      db: database.db,
      suppliers,
      logger,
    });
    return {
      pass: async (signal) => {
        await correctCosts(signal);
        return undefined;
      },
      close: () => database.close(),
    };
  },
  'clear-pictures': async (env, logger) => {
    const settings = readPictureChoreSettings(env);
    const database = await openDatabase(env, 'clear-pictures', logger);
    const storage = createObjectStorage(settings.objectStorage);
    const clearPictures = createPictureChore({
      db: database.db,
      storage,
      deployment:
        settings.OFFSCREEN_DEPLOYMENT === 'development-poc'
          ? 'development'
          : 'release',
    });
    return {
      pass: async (signal) => {
        await clearPictures(signal);
        return undefined;
      },
      close: async () => {
        await database.close();
        storage.destroy();
      },
    };
  },
  'erase-accounts': async (env, logger) => {
    const database = await openDatabase(env, 'erase-accounts', logger);
    const { erasureRun } = createAccountErasureServices(database.db, logger);
    return {
      pass: async () =>
        toErasureChoreReport(await erasureRun.eraseDueAccounts()),
      close: () => database.close(),
    };
  },
};

export const choreWiring: ChoreWiring = {
  createLogger: (level) => createLogger({ serviceName: 'game-worker', level }),
  open: (name, env, logger) => chores[name](env, logger),
};
