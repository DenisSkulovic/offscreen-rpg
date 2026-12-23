import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readEndpointOrigin,
  readSampleRatio,
} from './telemetry-options.rules.js';

test('OBS-7 an http or https endpoint is read as its origin', () => {
  assert.equal(
    readEndpointOrigin('http://collector.test:4317/v1?token=x'),
    'http://collector.test:4317',
  );
  assert.equal(
    readEndpointOrigin('https://user:pass@collector.test/path'),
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
      () => readEndpointOrigin(endpoint),
      (error: Error) =>
        fault.test(error.message) && !error.message.includes('hunter2'),
    );
  }
});

test('OBS-7 OBS-12 the sample ratio is from 0 to 1, and 1 when none is given', () => {
  assert.equal(readSampleRatio(undefined), 1);
  for (const ratio of [0, 0.5, 1]) {
    assert.equal(readSampleRatio(ratio), ratio);
  }
  for (const ratio of [-0.001, 1.001, 2, Number.NaN]) {
    assert.throws(() => readSampleRatio(ratio), /sample ratio/, String(ratio));
  }
});
