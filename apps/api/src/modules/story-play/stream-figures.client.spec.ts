// Specification: the figures of the event streams of a process (API-136 to API-138).
import { metrics } from '@opentelemetry/api';
import { expect, test } from 'vitest';
import {
  ended,
  open,
  recordStreams,
} from '../../../test/fixtures/stream-figures.js';
import { stub } from '../../../test/fixtures/stub.js';
import { StreamFiguresClient } from './stream-figures.client.js';

test('API-136 API-137 API-138 streams count as open by kind, and each end once, by its first reason', async () => {
  const collect = recordStreams();
  const figures = new StreamFiguresClient();

  const first = figures.opened('participant');
  figures.opened('participant');
  figures.opened('developer');
  first('not_allowed');
  first('reader_left');

  await expect(collect()).resolves.toStrictEqual([
    open('participant', 1),
    open('developer', 1),
    ended('participant', 'not_allowed'),
  ]);
});

test('API-63 a failing meter counts nothing and fails nothing', () => {
  const fail = () => {
    throw new Error('meter failed');
  };
  metrics.disable();
  metrics.setGlobalMeterProvider({
    getMeter: () =>
      stub<ReturnType<typeof metrics.getMeter>>({
        createUpDownCounter: () => ({ add: fail }),
        createCounter: () => ({ add: fail }),
      }),
  });
  const figures = new StreamFiguresClient();

  expect(() => {
    figures.opened('participant')('stopping');
  }).not.toThrow();
});
