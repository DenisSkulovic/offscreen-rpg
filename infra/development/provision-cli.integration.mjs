// The live play scripts read the route through compiled Story Play's writer route schema.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setupHost } from './config/host.mjs';
import { setupPlay } from './config/play.mjs';
import { setupService } from './config/services.mjs';
import { validateLivePlayRoute } from './config/play-files.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
const STORY_PLAY_SCHEMAS = join(
  REPO,
  'packages/domain/story-play/dist/src/schemas/index.js',
);
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const FAKE_MODELS_API_KEY = 'sk-or-v1-' + 'a'.repeat(48);

const disposableRoots = [];

function assertBuiltExports() {
  assert.ok(
    existsSync(STORY_PLAY_SCHEMAS),
    'story-play dist missing; run pnpm --filter @offscreen/story-play build',
  );
}

function liveRoute() {
  return {
    transport: 'live',
    routeId: 'live-test',
    routeVersion: '1',
    supplier: 'openrouter',
    providerId: 'openai',
    modelId: 'openai/gpt-4o-mini',
    issuer: 'dev',
    billingNamespace: 'dev',
    endpoint: OPENROUTER_ENDPOINT,
    priceVersion: 'dev-1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxInputTokensPerStep: 128_000,
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 8192,
    capMicrousd: {
      initialization: '300000',
      opening: '250000',
      continuation: '200000',
    },
  };
}

function options(webPort, apiPort, postgresPort) {
  return {
    context: 'provision-cli-test',
    webPort,
    apiPort,
    postgresPort,
  };
}

function write(dir, name, body) {
  writeFileSync(join(dir, name), body, { mode: 0o600 });
}

/** Throwaway checkout that symlinks built packages so CLIs resolve dist like production. */
function isolatedLiveCheckout() {
  const dir = mkdtempSync(join(tmpdir(), 'offscreen-provision-cli-'));
  disposableRoots.push(dir);
  mkdirSync(join(dir, 'infra'), { recursive: true });
  for (const link of [
    ['packages', join(REPO, 'packages')],
    ['compose.yaml', join(REPO, 'compose.yaml')],
    ['infra/development', join(REPO, 'infra/development')],
  ]) {
    const target = join(dir, link[0]);
    if (!existsSync(target)) symlinkSync(link[1], target);
  }
  setupHost(dir, options('5100', '5101', '25433'));
  setupService(dir, 'redis', { port: '26479' });
  setupService(dir, 'temporal', { port: '27433', uiPort: '28433' });
  setupService(dir, 'objects', { port: '28533' });
  setupPlay(dir, '29533');
  write(dir, '.env.play.route.json', `${JSON.stringify(liveRoute())}\n`);
  write(dir, '.env.play.provider', `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\n`);
  return dir;
}

after(() => {
  for (const root of disposableRoots)
    rmSync(root, { recursive: true, force: true });
});

test('validateLivePlayRoute returns the live route the Worker reads', async () => {
  assertBuiltExports();
  const { route } = await validateLivePlayRoute(isolatedLiveCheckout());
  assert.equal(route.endpoint, OPENROUTER_ENDPOINT);
  assert.equal(route.modelId, 'openai/gpt-4o-mini');
});

test('validateLivePlayRoute refuses a route Story Play does not accept', async () => {
  assertBuiltExports();
  const dir = isolatedLiveCheckout();
  const broken = { ...liveRoute(), maxOutputTokensPerStep: 0 };
  write(dir, '.env.play.route.json', `${JSON.stringify(broken)}\n`);
  await assert.rejects(validateLivePlayRoute(dir), /not a writer route/);
});
