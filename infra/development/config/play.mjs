// Story play's setup and the settings of its API and Worker.
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { DATABASE, projectName, readCompose } from './checkout.mjs';
import { port, secret } from './values.mjs';
import { readRole } from './role.mjs';
import { otherOptionalPorts } from './optional-ports.mjs';
import {
  PLAY_FILE,
  PLAY_KEYS,
  PLAY_KEYS_LEGACY,
  playConfigured,
  readPlayProviderKey,
  readPlayWriterRoutes,
} from './play-files.mjs';
import {
  readPrivateNamed,
  serialize,
  writeExclusive,
} from './private-files.mjs';
import { OBJECTS_BUCKET, OBJECTS_FILE, OBJECTS_KEYS } from './objects.mjs';
import { validateIdentity } from '../host-identity.mjs';

const PLAY_QUEUE = 'story-play-dev';

const BUILD_ID = 'dev';

/** Creates the story-play secrets once; the redis, temporal and objects services must be configured. */
export function setupPlay(root, healthPort) {
  const compose = readCompose(root);
  const health = port(healthPort, 'worker health port');
  for (const role of ['redisRuntime', 'temporalPorts', 'objectsPorts'])
    readRole(root, role);
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (
    [compose.web, compose.api, compose.pg].includes(health) ||
    otherOptionalPorts(root, project, PLAY_FILE).includes(health)
  )
    throw new Error('worker health port must differ from other ports');
  writeExclusive(
    join(root, PLAY_FILE),
    serialize({
      WORKER_HEALTH_PORT: health,
      PAYLOAD_CODEC_KEY: secret(),
      STORY_QUOTE_KEY: secret(),
    }),
    0o600,
  );
  return project;
}

/** The story settings the API and Worker must agree on; every value is derived from role files. */
function playShared(root) {
  const compose = readCompose(root);
  const play = readPrivateNamed(root, PLAY_FILE, [PLAY_KEYS, PLAY_KEYS_LEGACY]);
  const temporal = readRole(root, 'temporalPorts');
  const objects = readRole(root, 'objectsPorts');
  const keys = readPrivateNamed(root, OBJECTS_FILE, [OBJECTS_KEYS]);
  const writerRoutes = readPlayWriterRoutes(root);
  return {
    play,
    writerRoutes,
    env: {
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      REDIS_URL: readRole(root, 'redisRuntime').CACHE_REDIS_URL,
      TEMPORAL_ADDRESS: `127.0.0.1:${temporal.TEMPORAL_PORT}`,
      TEMPORAL_NAMESPACE: compose.values.COMPOSE_PROJECT_NAME,
      TEMPORAL_TASK_QUEUE: PLAY_QUEUE,
      PAYLOAD_CODEC_KEYS: JSON.stringify({
        current: { id: 'dev', key: play.PAYLOAD_CODEC_KEY },
        previous: [],
      }),
      WRITER_ROUTES: JSON.stringify(writerRoutes),
      OBJECT_STORAGE_BUCKET: OBJECTS_BUCKET,
      OBJECT_STORAGE_REGION: 'us-east-1',
      OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${objects.OBJECT_STORAGE_PORT}`,
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
      AWS_ACCESS_KEY_ID: keys.OBJECT_STORAGE_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: keys.OBJECT_STORAGE_SECRET_ACCESS_KEY,
    },
  };
}

export function playApi(root) {
  const { play, env } = playShared(root);
  return {
    ...env,
    OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc',
    STORY_QUOTE_TTL: '600',
    STORY_QUOTE_KEYS: JSON.stringify({
      current: { kid: 'dev', key: play.STORY_QUOTE_KEY },
      previous: [],
    }),
    STARTER_CONTENT_DIR: join(realpathSync(root), 'content/starter'),
  };
}

export function playWorker(root) {
  const { play, writerRoutes, env } = playShared(root);
  const worker = {
    ...env,
    NODE_ENV: 'development',
    DATABASE_URL: readRole(root, 'api').DATABASE_URL,
    DB_POOL_MAX: '4',
    OTEL_SDK_DISABLED: 'true',
    WORKER_ROLE: 'story-play',
    WORKER_DEPLOYMENT_NAME: PLAY_QUEUE,
    WORKER_BUILD_ID: BUILD_ID,
    HEALTH_HOST: '127.0.0.1',
    HEALTH_PORT: play.WORKER_HEALTH_PORT,
  };
  if (writerRoutes.scripted) {
    worker.MODELS_SCRIPT_MODULE = join(
      realpathSync(root),
      'infra/development/scripted-model.mjs',
    );
  }
  if (writerRoutes.live) {
    worker.MODELS_API_KEY = readPlayProviderKey(root);
  }
  return worker;
}

/** Live provisioning requires story play and a validated live route file. */
export function assertLivePlayProvisioning(root) {
  if (!playConfigured(root)) throw new Error('story play is not configured');
  const project = projectName(root);
  validateIdentity(root, project);
  readRole(root, 'migrate');
  return {
    target: {
      project,
      database: DATABASE,
      role: 'game_migrate',
    },
  };
}
