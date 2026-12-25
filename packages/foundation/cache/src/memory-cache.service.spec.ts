import { metrics } from '@opentelemetry/api';
import {
  DataPointType,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';
import { expect, test, vi } from 'vitest';
import { MemoryCacheService } from './memory-cache.service.js';

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {
    await Promise.resolve();
  }
  protected async onShutdown(): Promise<void> {
    await Promise.resolve();
  }
}

const NAME = 'probe.value';
const HOUR = 3_600_000;
const CACHE_NAME = { 'offscreen.cache.name': NAME };

/** The size of a value under a one-character key: `{"text":"…"}` is 11 characters and its text. */
function bytesOf(length: number): number {
  return 2 * (1 + 11 + length);
}

function valueOf(length: number): { text: string } {
  return { text: 'x'.repeat(length) };
}

/** The point of the requests with this outcome. */
function requests(outcome: string, value: number) {
  return {
    name: 'offscreen.cache.requests',
    unit: '{request}',
    attributes: { ...CACHE_NAME, 'offscreen.cache.outcome': outcome },
    value,
  };
}

/** A cache on a clock that stands still, with a fresh meter provider and what it would export. */
function setup(options: { maxBytes?: number } = {}) {
  vi.useFakeTimers({ now: 0, toFake: ['performance', 'setTimeout'] });
  // No process is at time 0, which lru-cache reads as no start.
  vi.advanceTimersByTime(1000);
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  const cache = new MemoryCacheService<{ text: string }>({
    name: NAME,
    maxBytes: 10_000,
    lifetimeMs: HOUR,
    ...options,
  });
  return {
    cache,
    /** Keeps a value of this length, read just now. */
    keep: (key: string, length: number) => {
      cache.keep(key, valueOf(length), performance.now());
    },
    /** The bucket boundaries of the one histogram. */
    collectBoundaries: async () => {
      const { resourceMetrics } = await reader.collect();
      return resourceMetrics.scopeMetrics
        .flatMap(({ metrics: list }) => list)
        .flatMap((metric) =>
          metric.dataPointType === DataPointType.HISTOGRAM
            ? metric.dataPoints
            : [],
        )
        .flatMap(({ value }) => value.buckets.boundaries);
    },
    collect: async () => {
      const { resourceMetrics } = await reader.collect();
      return resourceMetrics.scopeMetrics.flatMap(({ metrics: list }) =>
        list.flatMap(({ descriptor: { name, unit }, dataPoints }) =>
          dataPoints.map(({ attributes, value }) => ({
            name,
            unit,
            attributes,
            value:
              typeof value === 'object' && 'sum' in value
                ? { count: value.count, sum: value.sum }
                : value,
          })),
        ),
      );
    },
  };
}

test('CA-37 CA-38 a kept value is found as itself, under its own key, in its own cache', () => {
  const { cache } = setup();
  const { cache: other } = setup();
  const value = valueOf(3);

  cache.keep('a', value, performance.now());

  expect(cache.find('a')).toBe(value);
  expect(cache.find('b')).toBeUndefined();
  expect(other.find('a')).toBeUndefined();
});

test('CA-39 the lifetime counts from the start of the read, not from its end', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const { cache } = setup();
  const startedAt = performance.now();
  vi.advanceTimersByTime(HOUR / 2);
  cache.keep('a', valueOf(3), startedAt);

  vi.advanceTimersByTime(HOUR / 2 - 1);
  expect(cache.find('a')).toBeDefined();

  vi.advanceTimersByTime(2);
  expect(cache.find('a')).toBeUndefined();
});

test('CA-39 a value whose read took longer than its lifetime is never found', () => {
  const { cache } = setup();
  const startedAt = performance.now();
  vi.advanceTimersByTime(HOUR + 1);

  cache.keep('a', valueOf(3), startedAt);

  expect(cache.find('a')).toBeUndefined();
});

test('CA-40 a lifetime is up to a tenth shorter, by chance', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.9999);
  const { cache, keep } = setup();
  keep('a', 3);

  vi.advanceTimersByTime(HOUR * 0.9 - 1);
  expect(cache.find('a')).toBeDefined();

  vi.advanceTimersByTime(100);
  expect(cache.find('a')).toBeUndefined();
});

test('CA-41 CA-42 the least recently used value makes room when the limit is passed by one byte', () => {
  const { cache, keep } = setup({ maxBytes: 3 * bytesOf(20) - 1 });
  keep('a', 20);
  keep('b', 20);
  cache.find('a');

  keep('c', 20);

  expect(cache.find('b')).toBeUndefined();
  expect(cache.find('a')).toBeDefined();
  expect(cache.find('c')).toBeDefined();
});

test('CA-41 CA-42 values that fill the limit exactly all stay', () => {
  const { cache, keep } = setup({ maxBytes: 2 * bytesOf(20) });

  keep('a', 20);
  keep('b', 20);

  expect(cache.find('a')).toBeDefined();
  expect(cache.find('b')).toBeDefined();
});

test('CA-43 a value larger than the whole limit is not kept and pushes nothing out', () => {
  const { cache, keep } = setup({ maxBytes: bytesOf(20) });
  keep('a', 20);

  keep('b', 21);

  expect(cache.find('b')).toBeUndefined();
  expect(cache.find('a')).toBeDefined();
});

test('CA-44 CA-45 finds are hits, keeps are misses with the time of their read, and an absent key alone is nothing', async () => {
  const { cache, collect } = setup();
  cache.find('never kept');
  const startedAt = performance.now();
  vi.advanceTimersByTime(250);
  cache.keep('a', valueOf(3), startedAt);
  cache.find('a');
  cache.find('a');

  expect(await collect()).toStrictEqual([
    requests('miss', 1),
    requests('hit', 2),
    {
      name: 'offscreen.cache.load.duration',
      unit: 's',
      attributes: CACHE_NAME,
      value: { count: 1, sum: 0.25 },
    },
  ]);
});

test('CA-44 a value too large to keep is a miss too', async () => {
  const { collect, keep } = setup({ maxBytes: 10 });

  keep('a', 20);

  expect(await collect()).toContainEqual(requests('miss', 1));
});

test('CA-45 a load of milliseconds is told from one of seconds', async () => {
  const { collectBoundaries, keep } = setup();

  keep('a', 3);

  expect(await collectBoundaries()).toStrictEqual([
    0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
  ]);
});

test('CA-46 values whose lifetime has passed make room without being counted', async () => {
  const { collect, keep } = setup({ maxBytes: 2 * bytesOf(20) });
  keep('a', 20);
  keep('b', 20);
  vi.advanceTimersByTime(HOUR + 1);

  keep('c', 20);

  expect(await collect()).not.toContainEqual(
    expect.objectContaining({ name: 'offscreen.cache.evictions' }),
  );
});

test('CA-46 a value removed for room is counted, one that expired or was kept again is not', async () => {
  const { cache, collect, keep } = setup({ maxBytes: 2 * bytesOf(20) });
  keep('a', 20);
  keep('a', 20);
  vi.advanceTimersByTime(HOUR + 1);
  cache.find('a');
  keep('b', 20);
  keep('c', 20);
  keep('d', 20);

  expect(await collect()).toContainEqual({
    name: 'offscreen.cache.evictions',
    unit: '{entry}',
    attributes: CACHE_NAME,
    value: 1,
  });
});
