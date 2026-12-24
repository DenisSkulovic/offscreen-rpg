// Story play's private files and writer routes.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { exists, readPrivateNamed } from './private-files.mjs';
import { port } from './values.mjs';
import { readPrivateFile } from '../host-identity.mjs';

/** Local scripted story play. `.env.play` present means the whole story set is supplied. */
export const PLAY_FILE = '.env.play';

export const PLAY_KEYS = [
  'WORKER_HEALTH_PORT',
  'PAYLOAD_CODEC_KEY',
  'STORY_QUOTE_KEY',
];

export const PLAY_KEYS_LEGACY = [...PLAY_KEYS, 'MODELS_TRANSPORT'];

const PLAY_ROUTE_FILE = '.env.play.route.json';

const PLAY_PROVIDER_FILE = '.env.play.provider';

const PLAY_PROVIDER_KEYS = ['MODELS_API_KEY'];

const LIVE_MODELS_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

/** Whether this checkout was prepared for story play. */
export function playConfigured(root) {
  return exists(join(root, PLAY_FILE));
}

export function configuredWorkerHealthPort(root) {
  if (!exists(join(root, PLAY_FILE))) return undefined;
  const play = readPrivateNamed(root, PLAY_FILE, [PLAY_KEYS]);
  return port(play.WORKER_HEALTH_PORT, 'WORKER_HEALTH_PORT');
}

/** Private OpenRouter credential for the live Worker transport only. */
export function readPlayProviderKey(root) {
  if (!playConfigured(root)) throw new Error('story play is not configured');
  if (!exists(join(root, PLAY_PROVIDER_FILE)))
    throw new Error(`${PLAY_PROVIDER_FILE} is missing`);
  return readPrivateNamed(root, PLAY_PROVIDER_FILE, [PLAY_PROVIDER_KEYS])
    .MODELS_API_KEY;
}

/** The live route as the API and Worker read it (`WRITER_ROUTES`), checked by compiled Story Play's schema. */
export async function validateLivePlayRoute(root) {
  const route = readLiveRoute(root);
  const schemas = join(
    root,
    'packages/domain/story-play/dist/src/schemas/index.js',
  );
  const { writerRoutesSchema } = await import(pathToFileURL(schemas).href);
  const parsed = writerRoutesSchema.safeParse({ live: route });
  if (!parsed.success) {
    throw new Error(
      `${PLAY_ROUTE_FILE} is not a writer route Story Play accepts`,
    );
  }
  return { route: parsed.data.live };
}

function readLiveRoute(root) {
  const label = PLAY_ROUTE_FILE;
  let text;
  try {
    text = readPrivateFile(join(root, label), label);
  } catch {
    throw new Error(`${label} must be a readable private JSON file`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label} must be valid JSON`);
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.endpoint !== LIVE_MODELS_ENDPOINT
  )
    throw new Error(
      `${label} endpoint must be the OpenRouter chat completions URL`,
    );
  return parsed;
}

function readBuiltinScriptedRoute() {
  return JSON.parse(
    readFileSync(new URL('../scripted-route.json', import.meta.url), 'utf8'),
  );
}

/** Writer routes projected to API and Worker; live is omitted until route and provider exist. */
export function readPlayWriterRoutes(root) {
  const routes = { scripted: readBuiltinScriptedRoute() };
  if (
    exists(join(root, PLAY_ROUTE_FILE)) &&
    exists(join(root, PLAY_PROVIDER_FILE))
  ) {
    routes.live = readLiveRoute(root);
  }
  return routes;
}
