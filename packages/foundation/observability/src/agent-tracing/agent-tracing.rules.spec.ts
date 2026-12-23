import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideAgentTracing } from './agent-tracing.rules.js';

const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';
const decided = (
  endpoint: string | undefined,
  apiKey: string | undefined = 'key',
  env: NodeJS.ProcessEnv = {},
) => decideAgentTracing({ endpoint, apiKey }, env);
const refused = {
  kind: 'refused',
  diagnostic: 'agent_tracing_config_invalid',
};

test('OBS-22 without an endpoint and a key, tracing is off', () => {
  for (const absent of [undefined, '']) {
    assert.deepEqual(
      decideAgentTracing({ endpoint: absent, apiKey: absent }, {}),
      { kind: 'off' },
    );
  }
});

test('OBS-23 only one of endpoint and key is refused', () => {
  for (const absent of [undefined, '']) {
    assert.deepEqual(
      decideAgentTracing({ endpoint: ENDPOINT, apiKey: absent }, {}),
      refused,
    );
    assert.deepEqual(
      decideAgentTracing({ endpoint: absent, apiKey: 'key' }, {}),
      refused,
    );
  }
});

test('OBS-23 an endpoint is https, or http on a loopback address, and carries no credentials', () => {
  for (const endpoint of [
    'http://127.0.0.1:6006/v1/traces',
    'http://[::1]:6006/v1/traces',
    'http://localhost:6006/v1/traces',
    'https://traces.example.test/v1/traces',
  ]) {
    assert.deepEqual(
      decided(endpoint),
      { kind: 'start', endpoint, apiKey: 'key' },
      endpoint,
    );
  }
  for (const endpoint of [
    'http://10.1.2.3:6006/v1/traces',
    'http://localhost.example.test/v1/traces',
    'ftp://127.0.0.1:6006/v1/traces',
    'http://user:secret@127.0.0.1:6006/v1/traces',
    'https://user@traces.example.test/v1/traces',
    'https://:secret@traces.example.test/v1/traces',
    'not a url',
  ]) {
    assert.deepEqual(decided(endpoint), refused, endpoint);
  }
});

test('OBS-23 a key is at most 512 printable characters without spaces', () => {
  for (const key of ['x', '!~', 'x'.repeat(512)]) {
    assert.equal(decided(ENDPOINT, key).kind, 'start', key);
  }
  for (const key of ['x'.repeat(513), 'two words', 'line\n', 'tab\t', 'é']) {
    assert.deepEqual(decided(ENDPOINT, key), refused, key);
  }
});

test('OBS-23 ambient OTLP headers refuse the configuration; blank ones do not', () => {
  for (const variable of [
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  ]) {
    assert.deepEqual(decided(ENDPOINT, 'key', { [variable]: 'a=b' }), refused);
    assert.equal(decided(ENDPOINT, 'key', { [variable]: '  ' }).kind, 'start');
  }
});
