// Specification tests of the development configuration: the inspection opt-in and story play.
import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { test, vi } from 'vitest';
import { join } from 'node:path';
import { emit } from '../config/emit.ts';
import { configuredWorkerHealthPort } from '../config/play-files.ts';
import type * as HostIdentity from '../host-identity.ts';
import {
  dbOnly,
  emitEnv,
  playCheckout,
  read,
  write,
} from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const APPLICATIONS = ['api', 'web', 'worker', 'migrate'];

const PLAY_ROUTE_FILE = '.env.play.route.json';

const PLAY_PROVIDER_FILE = '.env.play.provider';

const FAKE_MODELS_API_KEY = 'OFFSCREEN_DEV_MODELS_API_KEY_SENTINEL';

const LIVE_ROUTE = {
  transport: 'live',
  routeId: 'live-test',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-6-luna',
  issuer: 'dev',
  billingNamespace: 'dev',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  priceVersion: 'dev-1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '250000',
    outputMicrousdPerMillionTokens: '750000',
  },
  maxInputTokensPerStep: 922_000,
  reasoning: 'off',
  maxPhysicalDispatches: 1,
  maxOutputTokensPerStep: 8192,
  capMicrousd: {
    setup: '300000',
    opening: '250000',
    continuation: '200000',
  },
};

const scriptedRoute = (): unknown =>
  JSON.parse(
    readFileSync(new URL('../scripted-route.json', import.meta.url), 'utf8'),
  );

const routesOf = (environment: Record<string, string>): unknown =>
  JSON.parse(environment.WRITER_ROUTES ?? '');

const writeRoute = (dir: string, route: object) => {
  write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(route)}\n`);
};
const writeProviderKey = (dir: string) => {
  write(dir, PLAY_PROVIDER_FILE, `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\n`);
};

/** A checkout with story play, a live route and the provider's key. */
function liveCheckout(): string {
  const dir = playCheckout();
  writeRoute(dir, LIVE_ROUTE);
  writeProviderKey(dir);
  return dir;
}

const addLines = (dir: string, name: string, ...lines: string[]) => {
  write(dir, name, `${read(dir, name)}${lines.join('\n')}\n`);
};

test('DEV-45 the inspection opt-in lines are absent until someone adds them', () => {
  const dir = playCheckout();
  assert.ok(!('DEV_INSPECTORS' in emitEnv(dir, 'api')));
  assert.ok(!('OFFSCREEN_DEV_WORKBENCH' in emitEnv(dir, 'web')));
});

test('DEV-45 the inspection opt-in lines are accepted and reach only their own role', () => {
  const dir = playCheckout();
  addLines(dir, '.env.api', 'DEV_INSPECTORS=user-one,user-two');
  addLines(dir, '.env.web', 'OFFSCREEN_DEV_WORKBENCH=1');
  assert.equal(emitEnv(dir, 'api').DEV_INSPECTORS, 'user-one,user-two');
  assert.equal(emitEnv(dir, 'web').OFFSCREEN_DEV_WORKBENCH, '1');
  for (const role of APPLICATIONS) {
    const env = emitEnv(dir, role);
    assert.equal('DEV_INSPECTORS' in env, role === 'api', role);
    assert.equal('OFFSCREEN_DEV_WORKBENCH' in env, role === 'web', role);
  }
});

test('DEV-42 the switch of the memory of built-in storytellers is absent unless its line is added, and reaches the API and the Worker', () => {
  const name = 'STORYTELLER_REVISION_CACHE';
  const dir = playCheckout();
  for (const role of APPLICATIONS) {
    assert.ok(!(name in emitEnv(dir, role)), role);
  }
  addLines(dir, '.env.play', `${name}=off`);
  assert.deepEqual(
    APPLICATIONS.map((role) => emitEnv(dir, role)[name]),
    ['off', undefined, 'off', undefined],
  );
  assert.ok(configuredWorkerHealthPort(dir));
});

test('no role carries a preview Redis address', () => {
  const dir = playCheckout();
  for (const role of APPLICATIONS) {
    assert.doesNotMatch(emit(dir, role), /PREVIEW_/, role);
  }
});

test('an inspector list is refused until story play is configured', () => {
  const dir = dbOnly();
  addLines(dir, '.env.api', 'DEV_INSPECTORS=user-one');
  assert.throws(() => emit(dir, 'api'), /needs story play/);
});

const STRIPE_NAMES = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_MEMBERSHIP_PRICE_ID',
];

const stripeLines = (values: readonly string[]) =>
  STRIPE_NAMES.map((name, index) => `${name}=${values[index] ?? ''}`);

test.each([
  ['all empty', ['', '', '']],
  ['one filled', ['sk_test_abc', '', '']],
  ['all filled', ['sk_test_abc', 'whsec_abc', 'price_abc']],
])(
  'DEV-28 the Stripe settings are accepted, empty or filled, and reach the API, and without the broker nothing else: %s',
  (_, values) => {
    const dir = playCheckout();
    addLines(dir, '.env.api', ...stripeLines(values));
    const api = emitEnv(dir, 'api');
    assert.deepEqual(
      STRIPE_NAMES.map((name) => api[name]),
      values,
    );
    for (const role of ['web', 'worker', 'migrate']) {
      assert.doesNotMatch(emit(dir, role), /STRIPE_/, role);
    }
  },
);

test('DEV-28 the Stripe settings and an inspector list go together', () => {
  const dir = playCheckout();
  addLines(dir, '.env.api', ...stripeLines([]), 'DEV_INSPECTORS=user-one');
  const api = emitEnv(dir, 'api');
  assert.equal(api.DEV_INSPECTORS, 'user-one');
  assert.equal(api.STRIPE_SECRET_KEY, '');
});

const TOGETHER = `${STRIPE_NAMES.join(', ')} go all or none`;

test.each([
  ['the first line alone, in the API file', 'api', [0], TOGETHER],
  ['the first line missing, in the API file', 'api', [1, 2], TOGETHER],
  ['all lines in the Web file', 'web', [0, 1, 2], 'line 3 is not one of them'],
  [
    'all lines in the migration file',
    'migrate',
    [0, 1, 2],
    'line 4 is not one of them',
  ],
])(
  'DEV-28 an incomplete set of Stripe lines, or one in another file, is refused: %s',
  (_, role, kept, why) => {
    const dir = playCheckout();
    const all = STRIPE_NAMES.map((name) => `${name}=secret-id`);
    addLines(
      dir,
      `.env.${role}`,
      ...all.filter((_line, index) => kept.includes(index)),
    );
    // Its whole text, so no value is in it.
    assert.throws(() => emit(dir, role), {
      message: `.env.${role} must contain exactly the expected keys; ${why}`,
    });
  },
);

test('story play always projects built-in scripted routes and the script module', () => {
  const dir = playCheckout();
  const api = emitEnv(dir, 'api');
  const worker = emitEnv(dir, 'worker');
  assert.deepEqual(routesOf(api), { scripted: scriptedRoute() });
  assert.equal(worker.WRITER_ROUTES, api.WRITER_ROUTES);
  assert.match(
    worker.MODELS_SCRIPT_MODULE ?? '',
    /\/infra\/development\/scripted-model\.ts$/,
  );
  assert.ok(!('MODELS_API_KEY' in worker));
  for (const absent of ['MODELS_API_KEY', 'MODELS_SCRIPT_MODULE']) {
    assert.ok(!(absent in api), absent);
  }
});

test('DEV-42 live files add a live route; only the Worker receives the API key', () => {
  const dir = liveCheckout();
  const worker = emitEnv(dir, 'worker');
  assert.deepEqual(routesOf(worker), {
    scripted: scriptedRoute(),
    live: LIVE_ROUTE,
  });
  assert.equal(emitEnv(dir, 'api').WRITER_ROUTES, worker.WRITER_ROUTES);
  assert.equal(worker.MODELS_API_KEY, FAKE_MODELS_API_KEY);
  assert.ok('MODELS_SCRIPT_MODULE' in worker);
  for (const role of ['api', 'web', 'migrate']) {
    assert.doesNotMatch(emit(dir, role), /MODELS_/, role);
  }
});

test('a provider key without a live route leaves only the scripted route', () => {
  const dir = playCheckout();
  writeProviderKey(dir);
  const worker = emitEnv(dir, 'worker');
  assert.deepEqual(routesOf(worker), { scripted: scriptedRoute() });
  assert.ok(!('MODELS_API_KEY' in worker));
});

test('invalid live configuration refuses before emission: a route to another host', () => {
  const dir = liveCheckout();
  writeRoute(dir, {
    ...LIVE_ROUTE,
    endpoint: 'https://models.e2e.invalid/v1/chat/completions',
  });
  assert.throws(() => emit(dir, 'api'), /OpenRouter/);
  assert.throws(() => emit(dir, 'worker'), /OpenRouter/);
});

test('invalid live configuration refuses before emission: a provider key others can read', () => {
  const dir = liveCheckout();
  chmodSync(join(dir, PLAY_PROVIDER_FILE), 0o644);
  assert.throws(() => emit(dir, 'worker'), /group or others/);
});
