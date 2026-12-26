import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { createLogger, createStdoutDestination } from '../../src/index.js';
import { fakeStdout } from '../fixtures/stdout.js';

// The factories are wiring, so they have no spec beside them: they are proven here.

const ONE_LINE = /^[^\n]*\n$/;

/** A logger destination over a stream that keeps what is written to it. */
function setup() {
  const { stream, writes } = fakeStdout();
  return { destination: createStdoutDestination(stream), writes };
}

/** What the logger wrote, as the parsed JSON lines. */
function parse(writes: readonly string[]) {
  return writes.map((line) =>
    z.record(z.string(), z.unknown()).parse(JSON.parse(line)),
  );
}

/** What is written to the process's own stdout. */
function captureStdout() {
  const writes: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    writes.push(String(line));
    return true;
  });
  return writes;
}

test('OBS-1 the logger writes one JSON line with service, level name, time and message', () => {
  const { destination, writes } = setup();
  const logger = createLogger(
    { serviceName: 'example-api', level: 'info' },
    destination,
  );

  logger.info({ outcome: 'ok' }, 'request completed');

  expect(writes).toStrictEqual([expect.stringMatching(ONE_LINE)]);
  expect(parse(writes)).toStrictEqual([
    {
      service: 'example-api',
      level: 'info',
      time: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown,
      outcome: 'ok',
      msg: 'request completed',
    },
  ]);
});

test('OBS-1 records below the configured level are not written', () => {
  const { destination, writes } = setup();
  const logger = createLogger({ serviceName: 's', level: 'warn' }, destination);

  logger.info('hidden');

  expect(writes).toStrictEqual([]);
});

test('OBS-1 a record at the configured level is written, and without a level the threshold is info', () => {
  const { destination, writes } = setup();
  createLogger({ serviceName: 's', level: 'warn' }, destination).warn('at');
  const byDefault = createLogger({ serviceName: 's' }, destination);

  byDefault.debug('below');
  byDefault.info('at default');

  expect(parse(writes).map((record) => record.msg)).toStrictEqual([
    'at',
    'at default',
  ]);
});

test.todo('OBS-56 a log call never throws, whatever it is given');

test.todo(
  'OBS-61 of an error, however it is given, only its class and code are written',
);

test('OBS-1 without a destination the lines go to stdout', () => {
  const writes = captureStdout();

  createLogger({ serviceName: 's' }).info('to stdout');

  vi.restoreAllMocks();
  expect(parse(writes).map((record) => record.msg)).toStrictEqual([
    'to stdout',
  ]);
});

test('OBS-1 a destination made without a stream writes to stdout', () => {
  const writes = captureStdout();

  createStdoutDestination().write('line\n');

  vi.restoreAllMocks();
  expect(writes).toStrictEqual(['line\n']);
});
