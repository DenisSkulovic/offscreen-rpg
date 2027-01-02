// The one API process that `pnpm dev:load:pages` measures (DEV-95), with settings of its own alone.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { freePort } from '@offscreen/config/free-port';
import { processSampleSchema, type ProcessSample } from './pages-sample.ts';

const MAIN = fileURLToPath(
  new URL('../../../apps/api/dist/src/main.js', import.meta.url),
);
const PROBE = new URL('pages-probe.ts', import.meta.url).href;
const STARTERS = fileURLToPath(
  new URL('../../../content/starter', import.meta.url),
);
export const ORIGIN = 'http://localhost:3000';
const START_MS = 30_000;

export interface ApiProcess {
  readonly url: string;
  reset(): void;
  sample(): Promise<ProcessSample>;
  /** Resolves once the process has ended; `SIGKILL` ends it without its own stop. */
  stop(signal?: 'SIGTERM' | 'SIGKILL'): Promise<void>;
}

export interface ApiSettings {
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly secret: string;
  readonly streams: number;
}

/** A writing service that nothing reaches: no Worker runs, and the address is not one. */
const NO_ROUTE = {
  supplier: 'scripted',
  providerId: 'load',
  modelId: 'load/scripted',
  endpoint: 'https://models.load.invalid/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxOutputTokensPerStep: 1024,
  capMicrousd: { setup: '1', opening: '1', continuation: '1' },
};

/** Nothing of the caller's environment reaches the process, so no service of theirs does. */
function toEnvironment(settings: ApiSettings, port: number) {
  const key = randomBytes(32).toString('base64url');
  return {
    NODE_ENV: 'production',
    API_HOST: '127.0.0.1',
    API_PORT: String(port),
    API_STORY_STREAMS_PER_PROCESS: String(settings.streams),
    APP_ORIGIN: ORIGIN,
    BETTER_AUTH_SECRET: settings.secret,
    GITHUB_CLIENT_ID: 'load',
    GITHUB_CLIENT_SECRET: 'load',
    DATABASE_URL: settings.databaseUrl,
    REDIS_URL: settings.redisUrl,
    OTEL_SDK_DISABLED: 'true',
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    STARTER_CONTENT_DIR: STARTERS,
    // Nothing listens here: the scenes make no start.
    TEMPORAL_ADDRESS: '127.0.0.1:1',
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: 'load',
    PAYLOAD_CODEC_KEYS: JSON.stringify({
      current: { id: 'load', key },
      previous: [],
    }),
    WRITER_ROUTES: JSON.stringify({ scripted: NO_ROUTE }),
    OBJECT_STORAGE_BUCKET: 'load',
    OBJECT_STORAGE_REGION: 'us-east-1',
    OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:1',
    OBJECT_STORAGE_ACCESS_KEY_ID: 'load',
    OBJECT_STORAGE_SECRET_ACCESS_KEY: 'load',
  };
}

export async function startApiProcess(
  settings: ApiSettings,
  /** Of the process that this one takes the place of. */
  samePort?: number,
): Promise<ApiProcess> {
  const port = samePort ?? (await freePort());
  const child = spawn(process.execPath, ['--import', PROBE, MAIN], {
    env: toEnvironment(settings, port),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const ended = once(child, 'exit');
  /** The last of what it wrote, for a start that fails. */
  let output = '';
  await new Promise<void>((resolve, reject) => {
    const failed = () => {
      child.kill('SIGKILL');
      reject(new Error(`dev: the API did not start:\n${output}`));
    };
    const limit = setTimeout(failed, START_MS);
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8').on('data', (chunk: string) => {
        output = (output + chunk).slice(-4000);
        if (output.includes('api listening')) {
          clearTimeout(limit);
          resolve();
        }
      });
    }
    ended.then(failed, failed);
  });
  let stopping = false;
  const died = () => {
    if (!stopping) {
      console.error(`dev: the API ended:\n${output}`);
    }
  };
  ended.then(died, died);
  return {
    url: `http://127.0.0.1:${String(port)}`,
    reset: () => {
      child.send('reset');
    },
    sample: async () => {
      const answer = once(child, 'message');
      child.send('sample');
      const first: unknown[] = await Promise.race([answer, ended]);
      // An ended process gives its exit status instead, which is no sample.
      return processSampleSchema.parse(first[0]);
    },
    stop: async (signal = 'SIGTERM') => {
      stopping = true;
      child.kill(signal);
      await ended;
    },
  };
}
