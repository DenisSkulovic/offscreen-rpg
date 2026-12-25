// Story play's private files and writer routes.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { readPrivateNamed } from './key-value-files.ts';
import { exists, readPrivateFile } from './private-files.ts';
import { port } from './values.ts';

/** Local scripted story play. `.env.play` present means the whole story set is supplied. */
export const PLAY_FILE = '.env.play';

const PLAY_KEYS = [
  'WORKER_HEALTH_PORT',
  'PAYLOAD_CODEC_KEY',
  'STORY_QUOTE_KEY',
] as const;

const PLAY_ROUTE_FILE = '.env.play.route.json';

const PLAY_PROVIDER_FILE = '.env.play.provider';

const LIVE_MODELS_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

/** The routes as they are in their files; the API and Worker check them. */
interface WriterRoutes {
  scripted: unknown;
  live?: unknown;
}

/** Whether this checkout was prepared for story play. */
export function playConfigured(root: string): boolean {
  return exists(join(root, PLAY_FILE));
}

/** The story-play secrets, with the lines a developer may add. */
export function readPlay(root: string) {
  return readPrivateNamed(root, PLAY_FILE, PLAY_KEYS, [
    // A line that earlier checkouts still carry.
    ['MODELS_TRANSPORT'],
    ['STORYTELLER_REVISION_CACHE'],
  ]);
}

export function configuredWorkerHealthPort(root: string): number | undefined {
  if (!playConfigured(root)) {
    return undefined;
  }
  return port(readPlay(root).WORKER_HEALTH_PORT, 'WORKER_HEALTH_PORT');
}

/** Private OpenRouter credential for the live Worker transport only. */
export function readPlayProviderKey(root: string): string {
  return readPrivateNamed(root, PLAY_PROVIDER_FILE, ['MODELS_API_KEY'])
    .MODELS_API_KEY;
}

function readLiveRoute(root: string): object {
  const label = PLAY_ROUTE_FILE;
  let text: string;
  try {
    text = readPrivateFile(join(root, label), label);
  } catch {
    throw new Error(`${label} must be a readable private JSON file`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label} must be valid JSON`);
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('endpoint' in parsed) ||
    parsed.endpoint !== LIVE_MODELS_ENDPOINT
  ) {
    throw new Error(
      `${label} endpoint must be the OpenRouter chat completions URL`,
    );
  }
  return parsed;
}

function readBuiltinScriptedRoute(): unknown {
  return JSON.parse(
    readFileSync(new URL('../scripted-route.json', import.meta.url), 'utf8'),
  );
}

/** Writer routes projected to API and Worker; live is omitted until route and provider exist. */
export function readPlayWriterRoutes(root: string): WriterRoutes {
  const scripted = readBuiltinScriptedRoute();
  return exists(join(root, PLAY_ROUTE_FILE)) &&
    exists(join(root, PLAY_PROVIDER_FILE))
    ? { scripted, live: readLiveRoute(root) }
    : { scripted };
}
