import { expect, test } from 'vitest';

import { decideAgentTracing } from './agent-tracing.rules.js';

const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';
const REFUSED = {
  kind: 'refused',
  diagnostic: 'agent_tracing_config_invalid',
};

test.each([{ absent: undefined }, { absent: '' }])(
  'OBS-22 with an endpoint and a key of "$absent", tracing is off',
  ({ absent }) => {
    const decision = decideAgentTracing(
      { endpoint: absent, apiKey: absent },
      {},
    );

    expect(decision).toStrictEqual({ kind: 'off' });
  },
);

test.each([
  { given: 'no key', endpoint: ENDPOINT, apiKey: undefined },
  { given: 'an empty key', endpoint: ENDPOINT, apiKey: '' },
  { given: 'no endpoint', endpoint: undefined, apiKey: 'key' },
  { given: 'an empty endpoint', endpoint: '', apiKey: 'key' },
])('OBS-23 $given beside the other is refused', ({ endpoint, apiKey }) => {
  const decision = decideAgentTracing({ endpoint, apiKey }, {});

  expect(decision).toStrictEqual(REFUSED);
});

test.each([
  { endpoint: 'http://127.0.0.1:6006/v1/traces' },
  { endpoint: 'http://[::1]:6006/v1/traces' },
  { endpoint: 'http://localhost:6006/v1/traces' },
  { endpoint: 'https://traces.example.test/v1/traces' },
])('OBS-23 the endpoint $endpoint is accepted', ({ endpoint }) => {
  const decision = decideAgentTracing({ endpoint, apiKey: 'key' }, {});

  expect(decision).toStrictEqual({ kind: 'start', endpoint, apiKey: 'key' });
});

test.each([
  { endpoint: 'http://10.1.2.3:6006/v1/traces' },
  { endpoint: 'http://localhost.example.test/v1/traces' },
  { endpoint: 'ftp://127.0.0.1:6006/v1/traces' },
  { endpoint: 'http://user:secret@127.0.0.1:6006/v1/traces' },
  { endpoint: 'https://user@traces.example.test/v1/traces' },
  { endpoint: 'https://:secret@traces.example.test/v1/traces' },
  { endpoint: 'not a url' },
])('OBS-23 the endpoint $endpoint is refused', ({ endpoint }) => {
  const decision = decideAgentTracing({ endpoint, apiKey: 'key' }, {});

  expect(decision).toStrictEqual(REFUSED);
});

test.each([{ apiKey: 'x' }, { apiKey: '!~' }, { apiKey: 'x'.repeat(512) }])(
  'OBS-23 the key "$apiKey" is accepted',
  ({ apiKey }) => {
    const decision = decideAgentTracing({ endpoint: ENDPOINT, apiKey }, {});

    expect(decision).toStrictEqual({
      kind: 'start',
      endpoint: ENDPOINT,
      apiKey,
    });
  },
);

test.each([
  { apiKey: 'x'.repeat(513) },
  { apiKey: 'two words' },
  { apiKey: 'line\n' },
  { apiKey: 'tab\t' },
  { apiKey: 'é' },
])('OBS-23 the key "$apiKey" is refused', ({ apiKey }) => {
  const decision = decideAgentTracing({ endpoint: ENDPOINT, apiKey }, {});

  expect(decision).toStrictEqual(REFUSED);
});

test.each([
  { variable: 'OTEL_EXPORTER_OTLP_HEADERS' },
  { variable: 'OTEL_EXPORTER_OTLP_TRACES_HEADERS' },
])('OBS-23 headers in $variable refuse the configuration', ({ variable }) => {
  const env = { [variable]: 'a=b' };

  const decision = decideAgentTracing(
    { endpoint: ENDPOINT, apiKey: 'key' },
    env,
  );

  expect(decision).toStrictEqual(REFUSED);
});

test.each([
  { variable: 'OTEL_EXPORTER_OTLP_HEADERS' },
  { variable: 'OTEL_EXPORTER_OTLP_TRACES_HEADERS' },
])('OBS-23 a blank $variable refuses nothing', ({ variable }) => {
  const env = { [variable]: '  ' };

  const decision = decideAgentTracing(
    { endpoint: ENDPOINT, apiKey: 'key' },
    env,
  );

  expect(decision.kind).toBe('start');
});
