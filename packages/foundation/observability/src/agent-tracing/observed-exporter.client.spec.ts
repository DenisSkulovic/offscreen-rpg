import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';
import { expect, test } from 'vitest';

import { ObservedExporter } from './observed-exporter.client.js';

type Result = Parameters<Parameters<SpanExporter['export']>[1]>[0];

/** A wrapped exporter that answers each export with the next of `codes`. */
function setup({ codes = [] }: { readonly codes?: readonly number[] } = {}) {
  const calls: unknown[] = [];
  const answers = [...codes];
  const inner: SpanExporter = {
    export: (spans, done) => {
      calls.push(spans);
      Reflect.apply(done, undefined, [{ code: answers.shift() }]);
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
  return { calls, exporter: new ObservedExporter(inner) };
}

test('OBS-28 a successful export is passed on and is no failure', () => {
  const { exporter, calls } = setup({ codes: [0] });
  const spans: ReadableSpan[] = [];
  const results: Result[] = [];

  exporter.export(spans, (result) => results.push(result));

  expect(exporter.failed()).toBe(false);
  expect(results).toStrictEqual([{ code: 0 }]);
  expect(calls[0]).toBe(spans);
});

test('OBS-28 a failed export is remembered, also after a later success', () => {
  const { exporter } = setup({ codes: [0, 1, 1, 0] });
  const results: Result[] = [];
  const done = (result: Result) => results.push(result);
  exporter.export([], done);

  exporter.export([], done);
  exporter.export([], done);
  exporter.export([], done);

  expect(exporter.failed()).toBe(true);
  expect(results).toStrictEqual([
    { code: 0 },
    { code: 1 },
    { code: 1 },
    { code: 0 },
  ]);
});

test('OBS-28 stopping and flushing reach the wrapped exporter', async () => {
  const { exporter, calls } = setup();

  await exporter.forceFlush();
  await exporter.shutdown();

  expect(calls).toStrictEqual(['flush', 'shutdown']);
});

test('OBS-28 an exporter with no flush of its own flushes at once', async () => {
  const exporter = new ObservedExporter({
    export: () => void 0,
    shutdown: () => Promise.resolve(),
  });

  const flushed = exporter.forceFlush();

  await expect(flushed).resolves.toBeUndefined();
});
