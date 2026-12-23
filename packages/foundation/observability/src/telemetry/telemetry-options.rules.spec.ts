import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideTelemetry } from './telemetry-options.rules.js';

const ENDPOINT = 'http://collector.test:4317';
const on = (options: { endpoint?: string; sampleRatio?: number }) =>
  decideTelemetry({ enabled: true, endpoint: ENDPOINT, ...options });

test('OBS-6 telemetry is off unless enabled is exactly true, whatever else is configured', () => {
  for (const enabled of [undefined, false, 'true', 'false', 1]) {
    const options = Object.assign<object, object>(
      { endpoint: 'ftp://h:1', sampleRatio: 2 },
      { enabled },
    );
    assert.equal(decideTelemetry(options), undefined, String(enabled));
  }
});

test('OBS-7 an http or https endpoint is read as its origin', () => {
  assert.equal(
    on({ endpoint: 'http://collector.test:4317/v1?token=x' })?.origin,
    'http://collector.test:4317',
  );
  assert.equal(
    on({ endpoint: 'https://user:pass@collector.test/path' })?.origin,
    'https://collector.test',
  );
});

test('OBS-7 a missing, malformed or non-HTTP endpoint is refused without its value', () => {
  for (const [endpoint, fault] of [
    [undefined, /without an endpoint/],
    ['', /without an endpoint/],
    ['http://user:hunter2@bad host', /not a valid URL/],
    ['ftp://hunter2:1', /http or https/],
    ['grpc://hunter2:4317', /http or https/],
  ] as const) {
    assert.throws(
      () =>
        decideTelemetry(
          Object.assign(
            { enabled: true },
            endpoint === undefined ? {} : { endpoint },
          ),
        ),
      (error: Error) =>
        fault.test(error.message) && !error.message.includes('hunter2'),
    );
  }
});

test('OBS-7 OBS-12 the sample ratio is from 0 to 1, and 1 when none is given', () => {
  assert.equal(on({})?.ratio, 1);
  for (const ratio of [0, 0.5, 1]) {
    assert.equal(on({ sampleRatio: ratio })?.ratio, ratio);
  }
  for (const ratio of [-0.001, 1.001, 2, Number.NaN]) {
    assert.throws(
      () => on({ sampleRatio: ratio }),
      /sample ratio/,
      String(ratio),
    );
  }
});
