// Specification: what a role makes of its settings, and the script module of a scripted route
// (WRK-2, WRK-50, WRK-51, SP-203).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConfigurationError } from '../dist/config/env.errors.js';
import { ScriptModuleClient } from '../dist/roles/script-module.client.js';
import {
  checkSuppliers,
  readDatabaseSettings,
  toLiveTransport,
  toModelOptions,
  toScriptedTransport,
} from '../dist/roles/story-play-settings.rules.js';

const route = {
  endpoint: 'https://provider.test/api/v1/chat/completions',
  providerId: 'provider',
  modelId: 'model',
  supplier: 'scripted',
};
const settings = {
  writerRoutes: { live: route, scripted: route },
  MODELS_API_KEY: 'key',
};
const refused = (name) => (error) => {
  assert.ok(error instanceof ConfigurationError);
  assert.equal(error.message, `Invalid Worker configuration: ${name}`);
  return true;
};
const fixture = (name) =>
  fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
const client = new ScriptModuleClient();
const refusedModule = refused('MODELS_SCRIPT_MODULE');

test('WRK-51: a live transport sends to its route with the key, and is refused without either', () => {
  const transport = toLiveTransport(settings);
  assert.equal(transport.kind, 'live');
  assert.equal(transport.baseURL, 'https://provider.test/api/v1');
  assert.equal(transport.endpointPath, '/chat/completions');
  assert.equal(transport.apiKey, 'key');
  assert.throws(
    () => toLiveTransport({ writerRoutes: { live: route } }),
    refused('MODELS_API_KEY'),
  );
  assert.throws(
    () => toLiveTransport({ writerRoutes: {} }),
    refused('WRITER_ROUTES'),
  );
});

test('WRK-50: a scripted transport answers from the script and carries no key', () => {
  const answers = { script: () => undefined, generation: () => undefined };
  const transport = toScriptedTransport(settings, answers);
  assert.equal(transport.kind, 'scripted');
  assert.equal(transport.script, answers.script);
  assert.equal(transport.generation, answers.generation);
  assert.ok(!('apiKey' in transport));
});

test("WRK-51: a route's models use its own model, and a mode without a route has none", () => {
  const transport = toLiveTransport(settings);
  const options = toModelOptions('scripted', transport, settings);
  assert.equal(options.model, 'model');
  assert.equal(options.transport, transport);
  assert.throws(
    () => toModelOptions('live', transport, { writerRoutes: {} }),
    refused('WRITER_ROUTES'),
  );
});

test('SP-203: a route naming another supplier than its transport bills through is refused', () => {
  checkSuppliers({ live: route }, { live: { supplier: 'scripted' } });
  assert.throws(
    () => checkSuppliers({ live: route }, { live: { supplier: 'other' } }),
    refused(
      'WRITER_ROUTES (the live route names supplier scripted, which its transport does not bill through)',
    ),
  );
});

test('WRK-2: a missing database setting is refused by its name', () => {
  assert.throws(
    () => readDatabaseSettings({}),
    (error) =>
      error instanceof ConfigurationError && /DATABASE_URL/.test(error.message),
  );
});

test('WRK-50: the script module is loaded with both its answers', async () => {
  const { script, generation } = await client.load(fixture('script.mjs'));
  assert.ok((await script({})) instanceof Response);
  assert.ok((await generation('id')) instanceof Response);
});

test('WRK-50: a module that is missing, lacks an answer or answers no Response is refused', async () => {
  for (const module of [
    undefined,
    fixture('none.mjs'),
    fixture('script-incomplete.mjs'),
    fixture('script-values.mjs'),
  ]) {
    await assert.rejects(client.load(module), refusedModule);
  }
  const wrong = await client.load(fixture('script-wrong-answer.mjs'));
  await assert.rejects(wrong.script({}), refusedModule);
  await assert.rejects(wrong.generation('id'), refusedModule);
});
