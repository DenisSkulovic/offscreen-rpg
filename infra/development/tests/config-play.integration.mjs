// Specification tests of the development configuration: the inspection opt-in and story play.
import { chmodSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { setupHost } from '../config/host.mjs';
import { setupService } from '../config/services.mjs';
import { setupPlay } from '../config/play.mjs';
import { emit } from '../config/emit.mjs';
import { readPlayProviderKey } from '../config/play-files.mjs';
import { checkout, emitEnv, options, write } from './config.fixture.mjs';

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

const PLAY_ROUTE_FILE = '.env.play.route.json';

const PLAY_PROVIDER_FILE = '.env.play.provider';

const FAKE_MODELS_API_KEY = 'OFFSCREEN_DEV_MODELS_API_KEY_SENTINEL';

function liveRoute(overrides = {}) {
  return {
    transport: 'live',
    routeId: 'live-test',
    routeVersion: '1',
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
    ...overrides,
  };
}

function playCheckout({ live = false, extras = {} } = {}) {
  const dir = checkout();
  setupHost(dir, options('4100', '4101', '15450'));
  setupService(dir, 'redis', { port: '16479' });
  setupService(dir, 'temporal', { port: '17433', uiPort: '18433' });
  setupService(dir, 'objects', { port: '18533' });
  setupPlay(dir, '19533');
  if (live) {
    const route = liveRoute(extras.route);
    write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(route)}\n`);
    write(
      dir,
      PLAY_PROVIDER_FILE,
      `MODELS_API_KEY=${extras.apiKey ?? FAKE_MODELS_API_KEY}\n`,
    );
  }
  return dir;
}

const addLine = (dir, name, line) =>
  write(dir, name, `${readFileSync(join(dir, name), 'utf8')}${line}\n`);

test('the inspection opt-in lines are accepted and reach only their own role', () => {
  const dir = playCheckout();
  assert.ok(!('DEV_INSPECTORS' in emitEnv(dir, 'api')));
  assert.ok(!('OFFSCREEN_DEV_WORKBENCH' in emitEnv(dir, 'web')));

  addLine(dir, '.env.api', 'DEV_INSPECTORS=user-one,user-two');
  addLine(dir, '.env.web', 'OFFSCREEN_DEV_WORKBENCH=1');
  const api = emitEnv(dir, 'api');
  assert.equal(api.DEV_INSPECTORS, 'user-one,user-two');
  assert.equal(api.OFFSCREEN_DEPLOYMENT, 'development-poc');
  assert.equal(emitEnv(dir, 'web').OFFSCREEN_DEV_WORKBENCH, '1');
  for (const role of ['api', 'web', 'worker', 'migrate']) {
    const env = emitEnv(dir, role);
    assert.ok(!('PREVIEW_REDIS_URL' in env), role);
    assert.ok(!('PREVIEW_SUBSCRIBER_REDIS_URL' in env), role);
    assert.equal('DEV_INSPECTORS' in env, role === 'api', role);
    assert.equal('OFFSCREEN_DEV_WORKBENCH' in env, role === 'web', role);
  }
});

test('an unknown, repeated or invalid opt-in line is refused without its value', () => {
  const dir = playCheckout();
  for (const [role, line, why] of [
    ['web', 'OFFSCREEN_DEV_WORKBENCH=0', /must be 1/],
    ['web', 'OFFSCREEN_DEV_WORKBENCH=true', /must be 1/],
    ['web', 'OFFSCREEN_DEV_WORKBENCH=', /must not be empty/],
    ['web', 'DEV_INSPECTORS=secret-id', /expected keys/],
    [
      'web',
      'OFFSCREEN_DEV_WORKBENCH=1\nOFFSCREEN_DEV_WORKBENCH=1',
      /repeat a key/,
    ],
    ['api', 'DEV_INSPECTORS=', /must not be empty/],
    ['api', 'DEV_INSPECTORS=secret-id,', /comma-separated/],
    ['api', 'DEV_INSPECTORS=secret-id,,other', /comma-separated/],
    ['api', `DEV_INSPECTORS=${'x'.repeat(257)}`, /comma-separated/],
    ['api', 'DEV_INSPECTORS=secret-id, other', /literal KEY=value/],
    ['api', 'DEV_INSPECTORS=a\nDEV_INSPECTORS=b', /repeat a key/],
    ['api', 'PREVIEW_SUBSCRIBER_REDIS_URL=secret-id', /expected keys/],
    ['api', 'OFFSCREEN_DEV_WORKBENCH=1', /expected keys/],
  ]) {
    const name = `.env.${role}`;
    const original = readFileSync(join(dir, name), 'utf8');
    addLine(dir, name, line);
    assert.throws(
      () => emit(dir, role),
      (error) =>
        why.test(error.message) && !error.message.includes('secret-id'),
      line,
    );
    write(dir, name, original);
  }
});

test('an inspector list is refused until story play is configured', () => {
  const dir = checkout();
  setupHost(dir, options('4300', '4301', '15460'));
  addLine(dir, '.env.api', 'DEV_INSPECTORS=user-one');
  assert.throws(() => emit(dir, 'api'), /needs story play/);
});

const STRIPE_NAMES = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_MEMBERSHIP_PRICE_ID',
];

test('DEV-28 the Stripe settings are accepted, empty or filled, and reach the API alone', () => {
  const dir = playCheckout();
  const original = readFileSync(join(dir, '.env.api'), 'utf8');
  for (const values of [
    ['', '', ''],
    ['sk_test_abc', '', ''],
    ['sk_test_abc', 'whsec_abc', 'price_abc'],
  ]) {
    write(dir, '.env.api', original);
    addLine(
      dir,
      '.env.api',
      STRIPE_NAMES.map((name, index) => `${name}=${values[index]}`).join('\n'),
    );
    const api = emitEnv(dir, 'api');
    assert.deepEqual(
      STRIPE_NAMES.map((name) => api[name]),
      values,
    );
  }
  addLine(dir, '.env.api', 'DEV_INSPECTORS=user-one');
  assert.equal(emitEnv(dir, 'api').DEV_INSPECTORS, 'user-one');
  for (const role of ['web', 'worker', 'migrate']) {
    const env = emitEnv(dir, role);
    assert.ok(!STRIPE_NAMES.some((name) => name in env), role);
  }
});

test('DEV-28 an incomplete set of Stripe lines, or one in another file, is refused', () => {
  const dir = playCheckout();
  const all = STRIPE_NAMES.map((name) => `${name}=secret-id`);
  for (const [role, lines] of [
    ['api', all.slice(0, 1)],
    ['api', all.slice(1)],
    ['web', all],
    ['migrate', all],
  ]) {
    const name = `.env.${role}`;
    const original = readFileSync(join(dir, name), 'utf8');
    addLine(dir, name, lines.join('\n'));
    assert.throws(
      () => emit(dir, role),
      (error) =>
        /expected keys/.test(error.message) &&
        !error.message.includes('secret-id'),
      `${role} ${lines.length}`,
    );
    write(dir, name, original);
  }
});

const CONFIG_CLI = fileURLToPath(new URL('../config.mjs', import.meta.url));

function configCli(dir, ...args) {
  return spawnSync(process.execPath, [CONFIG_CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
}

test('story play always projects built-in scripted routes and the script module', () => {
  const dir = playCheckout();
  const scripted = JSON.parse(
    readFileSync(new URL('../scripted-route.json', import.meta.url), 'utf8'),
  );
  const api = emitEnv(dir, 'api');
  const worker = emitEnv(dir, 'worker');
  const routes = JSON.parse(api.WRITER_ROUTES);
  assert.deepEqual(routes.scripted, scripted);
  assert.equal(worker.WRITER_ROUTES, api.WRITER_ROUTES);
  assert.match(worker.MODELS_SCRIPT_MODULE, /scripted-model\.mjs$/);
  assert.ok(!('MODELS_API_KEY' in api));
  assert.ok(!('MODELS_API_KEY' in worker));
  assert.ok(!('MODELS_SCRIPT_MODULE' in api));
  assert.ok(!('STORY_SYNTHETIC_FUNDING' in api));
});

test('readPlayProviderKey accepts exactly the private provider key file', () => {
  const dir = playCheckout({ live: true });
  assert.equal(readPlayProviderKey(dir), FAKE_MODELS_API_KEY);
  assert.throws(() => readPlayProviderKey(playCheckout()), /provider.*missing/);
  write(
    dir,
    PLAY_PROVIDER_FILE,
    `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\nEXTRA=1\n`,
  );
  assert.throws(() => readPlayProviderKey(dir), /expected keys/);
});

test('live files add a live route; only the Worker receives the API key', () => {
  const dir = playCheckout({ live: true });
  const api = emitEnv(dir, 'api');
  const worker = emitEnv(dir, 'worker');
  const route = liveRoute();
  const scripted = JSON.parse(
    readFileSync(new URL('../scripted-route.json', import.meta.url), 'utf8'),
  );
  const routes = JSON.parse(api.WRITER_ROUTES);
  assert.deepEqual(routes.live, route);
  assert.deepEqual(routes.scripted, scripted);
  assert.equal(worker.WRITER_ROUTES, api.WRITER_ROUTES);
  assert.equal(worker.MODELS_API_KEY, FAKE_MODELS_API_KEY);
  assert.ok(!('MODELS_API_KEY' in api));
  assert.equal(typeof worker.MODELS_SCRIPT_MODULE, 'string');
  for (const role of ['web', 'migrate']) {
    const env = emitEnv(dir, role);
    assert.ok(!('MODELS_API_KEY' in env), role);
    assert.ok(!('MODELS_SCRIPT_MODULE' in env), role);
  }
});

test('invalid live configuration refuses before emission', () => {
  const dir = playCheckout({ live: true });
  // Without the route file the live lane is simply not configured; scripted stays.
  rmSync(join(dir, PLAY_ROUTE_FILE));
  const scriptedOnly = emitEnv(dir, 'worker');
  assert.deepEqual(Object.keys(JSON.parse(scriptedOnly.WRITER_ROUTES)), [
    'scripted',
  ]);
  assert.ok(!('MODELS_API_KEY' in scriptedOnly));
  rmSync(join(dir, PLAY_PROVIDER_FILE));
  write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(liveRoute())}\n`);
  write(dir, PLAY_PROVIDER_FILE, `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\n`);
  write(
    dir,
    PLAY_ROUTE_FILE,
    `${JSON.stringify(liveRoute({ endpoint: 'https://models.e2e.invalid/v1/chat/completions' }))}\n`,
  );
  assert.throws(() => emit(dir, 'api'), /OpenRouter/);
  write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(liveRoute())}\n`);
  chmodSync(join(dir, PLAY_PROVIDER_FILE), 0o644);
  assert.throws(() => emit(dir, 'worker'), /0600|group or others/);
});

test('setup-play never overwrites existing play keys', () => {
  const dir = playCheckout();
  const before = readFileSync(join(dir, '.env.play'), 'utf8');
  assert.equal(configCli(dir, 'setup-play', '19533').status, 0);
  assert.equal(readFileSync(join(dir, '.env.play'), 'utf8'), before);
});
