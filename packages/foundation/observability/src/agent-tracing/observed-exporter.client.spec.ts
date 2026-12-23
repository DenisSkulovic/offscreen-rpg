import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';
import { ObservedExporter } from './observed-exporter.client.js';

type Result = Parameters<Parameters<SpanExporter['export']>[1]>[0];

/** A wrapped exporter that answers each export with the next of `codes`. */
function wrapped(codes: number[]) {
  const calls: unknown[] = [];
  const inner: SpanExporter = {
    export: (spans, done) => {
      calls.push(spans);
      Reflect.apply(done, undefined, [{ code: codes.shift() ?? 0 }]);
    },
    shutdown: () => {
      calls.push('shutdown');
      return Promise.resolve();
    },
    forceFlush: () => {
      calls.push('flush');
      return Promise.resolve();
    },
  };
  return { calls, observed: new ObservedExporter(inner) };
}

test('OBS-28 it remembers any failed export, also after a later success', () => {
  const { observed, calls } = wrapped([0, 1, 1, 0]);
  const results: Result[] = [];
  const spans: ReadableSpan[] = [];
  const send = () => {
    observed.export(spans, (result) => results.push(result));
  };
  send();
  assert.equal(observed.failed(), false);
  send();
  send();
  send();
  assert.equal(observed.failed(), true);
  assert.deepEqual(results, [
    { code: 0 },
    { code: 1 },
    { code: 1 },
    { code: 0 },
  ]);
  assert.equal(calls[0], spans);
});

test('OBS-28 stopping and flushing reach the wrapped exporter', async () => {
  const { observed, calls } = wrapped([]);
  await observed.forceFlush();
  await observed.shutdown();
  assert.deepEqual(calls, ['flush', 'shutdown']);
});

test('OBS-28 an exporter with no flush of its own flushes at once', async () => {
  const observed = new ObservedExporter({
    export: () => void 0,
    shutdown: () => Promise.resolve(),
  });
  await assert.doesNotReject(observed.forceFlush());
});
