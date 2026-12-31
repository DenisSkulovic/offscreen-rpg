// Story play's setup and the settings of its API and Worker.
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { isBasePort, projectName, readCompose } from './checkout.ts';
import { port, secret } from './values.ts';
import { readRole } from './role.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import {
  PLAY_FILE,
  playConfigured,
  readPlay,
  readPlayProviderKey,
  readPlayWriterRoutes,
} from './play-files.ts';
import { readPrivateNamed, serialize } from './key-value-files.ts';
import { writeExclusive } from './private-files.ts';
import { OBJECTS_BUCKET, OBJECTS_FILE, OBJECTS_KEYS } from './objects.ts';
import { validateIdentity } from '../host-identity.ts';

const PLAY_QUEUE = 'story-play-dev';

const BUILD_ID = 'dev';

/** An environment for one process. */
type Environment = Record<string, string>;

/** Creates the story-play secrets once; the redis, temporal and objects services must be configured. */
export function setupPlay(
  root: string,
  healthPort: string | undefined,
): string {
  const compose = readCompose(root);
  const health = port(healthPort, 'worker health port');
  for (const role of [
    'redisRuntime',
    'temporalPorts',
    'objectsPorts',
  ] as const) {
    readRole(root, role);
  }
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (
    isBasePort(compose, health) ||
    otherOptionalPorts(root, project, PLAY_FILE).includes(health)
  ) {
    throw new Error('worker health port must differ from other ports');
  }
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
function playShared(root: string) {
  const compose = readCompose(root);
  const play = readPlay(root);
  const temporal = readRole(root, 'temporalPorts');
  const objects = readRole(root, 'objectsPorts');
  const keys = readPrivateNamed(root, OBJECTS_FILE, OBJECTS_KEYS);
  const writerRoutes = readPlayWriterRoutes(root);
  const env: Environment = {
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
    ...(play.STORYTELLER_REVISION_CACHE !== undefined && {
      STORYTELLER_REVISION_CACHE: play.STORYTELLER_REVISION_CACHE,
    }),
  };
  return { play, live: writerRoutes.live !== undefined, env };
}

export function playApi(root: string): Environment {
  const { play, env } = playShared(root);
  return {
    ...env,
    STORY_QUOTE_TTL: '600',
    STORY_QUOTE_KEYS: JSON.stringify({
      current: { kid: 'dev', key: play.STORY_QUOTE_KEY },
      previous: [],
    }),
    STARTER_CONTENT_DIR: join(realpathSync(root), 'content/starter'),
  };
}

export function playWorker(root: string): Environment {
  const { play, live, env } = playShared(root);
  return {
    ...env,
    NODE_ENV: 'development',
    DATABASE_URL: readRole(root, 'api').DATABASE_URL,
    DB_POOL_MAX: '4',
    OTEL_SDK_DISABLED: 'true',
    // Every role that needs nothing more than development sets up: `billing` needs a broker.
    WORKER_ROLES: 'story-play',
    WORKER_DEPLOYMENT_NAME: PLAY_QUEUE,
    WORKER_BUILD_ID: BUILD_ID,
    HEALTH_HOST: '127.0.0.1',
    HEALTH_PORT: play.WORKER_HEALTH_PORT,
    MODELS_SCRIPT_MODULE: join(
      realpathSync(root),
      'infra/development/scripted-model.ts',
    ),
    ...(live && { MODELS_API_KEY: readPlayProviderKey(root) }),
  };
}

/** Live provisioning requires story play, the host identity and the migration role. */
export function assertLivePlayProvisioning(root: string): void {
  if (!playConfigured(root)) {
    throw new Error('story play is not configured');
  }
  validateIdentity(root, projectName(root));
  readRole(root, 'migrate');
}
