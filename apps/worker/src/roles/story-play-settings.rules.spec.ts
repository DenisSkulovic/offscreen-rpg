import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  liveWriterRoute,
  scriptedWriterRoute,
} from '../../test/fixtures/env.js';
import { ConfigurationError } from '../config/env.errors.js';
import {
  checkSuppliers,
  readDatabaseSettings,
  toDeployment,
  toLiveTransport,
  toModelOptions,
  toScriptedTransport,
} from './story-play-settings.rules.js';

const endpoint = 'https://provider.test/api/v1/chat/completions';
const live = { ...liveWriterRoute, endpoint, modelId: 'live-model' };
const scripted = { ...scriptedWriterRoute, endpoint, modelId: 'model' };
const settings = {
  writerRoutes: { live, scripted },
  MODELS_API_KEY: 'key',
};
const answers = {
  script: () => new Response(),
  generation: () => new Response(),
};
/** The bounds of one provider exchange. */
const exchange = {
  maxRequestBytes: 2_097_152,
  maxResponseBytes: 8_388_608,
  effectIdHeaders: ['x-generation-id'],
  endpointPath: '/chat/completions',
};
const refused = (name: string) => (error: unknown) => {
  assert.ok(error instanceof ConfigurationError);
  assert.equal(error.message, `Invalid Worker configuration: ${name}`);
  return true;
};

test('WRK-51: a live transport sends to its route with the key, and is refused without either', () => {
  assert.deepEqual(toLiveTransport(settings), {
    ...exchange,
    kind: 'live',
    baseURL: 'https://provider.test/api/v1',
    apiKey: 'key',
  });
  assert.throws(
    () =>
      toLiveTransport({
        writerRoutes: { live },
        MODELS_API_KEY: undefined,
      }),
    refused('MODELS_API_KEY'),
  );
  assert.throws(
    () => toLiveTransport({ writerRoutes: {}, MODELS_API_KEY: 'key' }),
    refused('WRITER_ROUTES'),
  );
});

test('WRK-50: a scripted transport answers from the script and carries no key', () => {
  assert.deepEqual(toScriptedTransport(settings, answers), {
    ...exchange,
    kind: 'scripted',
    baseURL: 'https://provider.test/api/v1',
    script: answers.script,
    generation: answers.generation,
  });
  assert.throws(
    () => toScriptedTransport({ writerRoutes: { live } }, answers),
    refused('WRITER_ROUTES'),
  );
});

test("WRK-51: a route's models use its own model, and a mode without a route has none", () => {
  const transport = toLiveTransport(settings);
  for (const [mode, model] of [
    ['live', 'live-model'],
    ['scripted', 'model'],
  ] as const) {
    const options = toModelOptions(mode, transport, settings);
    assert.equal(options.model, model);
    assert.equal(options.transport, transport);
    assert.deepEqual(options.caps, {
      events: 200_000,
      textUnits: 1_048_576,
      metadataBytes: 2_097_152,
      rawBytes: 8_388_608,
    });
  }
  assert.throws(
    () => toModelOptions('live', transport, { writerRoutes: {} }),
    refused('WRITER_ROUTES'),
  );
});

test('WRK-51: a live route is pinned to its provider and its prices; a scripted one to its provider', () => {
  const transport = toLiveTransport(settings);
  const routed = JSON.stringify(
    toModelOptions('live', transport, settings).routing,
  );
  const unpriced = JSON.stringify(
    toModelOptions('scripted', transport, {
      writerRoutes: { scripted: { ...scripted, providerId: 'chosen' } },
    }).routing,
  );
  assert.match(routed, /openai/);
  assert.match(routed, /0\.15/);
  assert.match(unpriced, /chosen/);
  assert.doesNotMatch(unpriced, /price/i);
});

test('SP-203: a route naming another supplier than its transport bills through is refused', () => {
  checkSuppliers({ live }, { live: { supplier: 'openrouter' } });
  assert.throws(() => {
    checkSuppliers({ live }, { live: { supplier: 'other' } });
  }, refused('WRITER_ROUTES (the live route names supplier openrouter, which its transport does not bill through)'));
});

test('WRK-2: a missing database setting is refused by its name', () => {
  assert.throws(
    () => readDatabaseSettings({}),
    (error) =>
      error instanceof ConfigurationError &&
      error.message.includes('DATABASE_URL'),
  );
});

test('WRK-44: the database settings are those of the Story Play Worker', () => {
  const read = readDatabaseSettings({
    DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db',
  });
  assert.match(JSON.stringify(read), /worker-story-play/);
});

test('WRK-53: only the development-poc deployment is a development one for Story Play', () => {
  assert.equal(toDeployment('development-poc'), 'development');
  for (const deployment of [undefined, 'staging', 'production'] as const) {
    assert.equal(toDeployment(deployment), 'release');
  }
});
