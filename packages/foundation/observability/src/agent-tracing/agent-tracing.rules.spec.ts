import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAcceptedConfig } from './agent-tracing.rules.js';

const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';
const accepted = (
  endpoint: string,
  apiKey = 'key',
  env: NodeJS.ProcessEnv = {},
) => isAcceptedConfig(endpoint, apiKey, env);

test('OBS-23 an endpoint is https, or http on a loopback address, and carries no credentials', () => {
  for (const endpoint of [
    'http://127.0.0.1:6006/v1/traces',
    'http://[::1]:6006/v1/traces',
    'http://localhost:6006/v1/traces',
    'https://traces.example.test/v1/traces',
  ]) {
    assert.equal(accepted(endpoint), true, endpoint);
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
    assert.equal(accepted(endpoint), false, endpoint);
  }
});

test('OBS-23 a key is at most 512 printable characters without spaces', () => {
  for (const key of ['x', '!~', 'x'.repeat(512)]) {
    assert.equal(accepted(ENDPOINT, key), true, key);
  }
  for (const key of [
    '',
    'x'.repeat(513),
    'two words',
    'line\n',
    'tab\t',
    'é',
  ]) {
    assert.equal(accepted(ENDPOINT, key), false, key);
  }
});

test('OBS-23 ambient OTLP headers refuse the configuration; blank ones do not', () => {
  for (const variable of [
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  ]) {
    assert.equal(accepted(ENDPOINT, 'key', { [variable]: 'a=b' }), false);
    assert.equal(accepted(ENDPOINT, 'key', { [variable]: '  ' }), true);
  }
});
