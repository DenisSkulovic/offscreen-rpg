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

type Log = ReturnType<typeof createLogger>;

/** What one call writes, as its parsed record. */
function record(call: (logger: Log) => void) {
  const { destination, writes } = setup();
  call(createLogger({ serviceName: 's' }, destination));
  return parse(writes)[0];
}

function unreadable(): never {
  throw new Error('PRIVATE-GETTER');
}

class StoreError extends Error {
  readonly code = '23505';
  readonly detail = 'PRIVATE-DETAIL';
}

function failure(): StoreError {
  return new StoreError('PRIVATE-MESSAGE', {
    cause: new Error('PRIVATE-CAUSE'),
  });
}

const SUMMARY = { errorClass: 'StoreError', code: '23505' };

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

test.each([
  {
    what: 'a field whose getter throws',
    fields: Object.defineProperty({ ok: 1 }, 'bad', {
      enumerable: true,
      get: unreadable,
    }),
    written: { ok: 1, bad: '[unreadable]' },
  },
  {
    what: 'a toJSON that throws',
    fields: { bad: { toJSON: unreadable } },
    written: { bad: '[unreadable]' },
  },
  {
    what: 'a proxy that refuses to be listed',
    fields: { bad: new Proxy({}, { ownKeys: unreadable }) },
    written: { bad: '[unreadable]' },
  },
  {
    what: 'a symbol',
    fields: { bad: Symbol('PRIVATE') },
    written: { bad: '[unwritable]' },
  },
  { what: 'a BigInt', fields: { big: 10n }, written: { big: '10' } },
])('OBS-56 OBS-65 $what is logged without throwing', ({ fields, written }) => {
  expect(
    record((logger) => {
      logger.info(fields, 'kept');
    }),
  ).toMatchObject({
    ...written,
    msg: 'kept',
  });
});

test('OBS-56 OBS-65 a cycle is marked and the rest is written', () => {
  const circle: Record<string, unknown> = { name: 'a' };
  circle.self = circle;

  expect(
    record((logger) => {
      logger.info({ circle });
    }),
  ).toMatchObject({
    circle: { name: 'a', self: '[circular]' },
  });
});

test('OBS-56 OBS-65 a message with a place for a value that cannot be written is still written', () => {
  expect(
    record((logger) => {
      logger.info('value %s', Symbol('PRIVATE'));
    }),
  ).toMatchObject({ msg: 'value [unwritable]' });
});

test('OBS-56 a record that nothing can list is still written', () => {
  const fields = new Proxy({}, { ownKeys: unreadable });

  expect(
    record((logger) => {
      logger.info(fields, 'kept');
    }),
  ).toMatchObject({
    msg: 'kept',
  });
});

test.each([
  {
    given: 'as err',
    call: (logger: Log) => {
      logger.error({ err: failure() });
    },
    written: { err: SUMMARY },
  },
  {
    given: 'as the first argument',
    call: (logger: Log) => {
      logger.error(failure());
    },
    written: { err: SUMMARY },
  },
  {
    given: 'deep under another field',
    call: (logger: Log) => {
      logger.error({ step: { failed: [failure()] } });
    },
    written: { step: { failed: [SUMMARY] } },
  },
  {
    given: "in a child logger's fields",
    call: (logger: Log) => {
      logger.child({ failed: failure() }).error('x');
    },
    written: { failed: SUMMARY },
  },
  {
    given: 'for a place in the message',
    call: (logger: Log) => {
      logger.error('failed: %s', failure());
    },
    written: {},
  },
])(
  'OBS-61 of an error given $given only class and code are written',
  ({ call, written }) => {
    const entry = record(call);

    expect(entry).toMatchObject(written);
    expect(JSON.stringify(entry)).not.toMatch(/PRIVATE|\bat /);
  },
);

test.each([
  {
    what: 'value',
    call: (logger: Log) => {
      logger.info({ value: 'v'.repeat(100_000) });
    },
    written: { value: `${'v'.repeat(4096)}[cut]` },
  },
  {
    what: 'message',
    call: (logger: Log) => {
      logger.info('m'.repeat(100_000));
    },
    written: { msg: `${'m'.repeat(4096)}[cut]` },
  },
])('OBS-66 a long $what is cut and marked', ({ call, written }) => {
  expect(record(call)).toMatchObject(written);
});

test('OBS-66 the largest record there can be still reaches stdout', () => {
  const { stream, writes } = fakeStdout();
  const worst = '\u0000'.repeat(100_000);

  createLogger({ serviceName: 's' }, createStdoutDestination(stream)).info(
    { many: Array.from({ length: 100_000 }, () => worst), [worst]: worst },
    worst,
  );

  expect(writes).toStrictEqual([expect.stringContaining('[cut]')]);
});

test("OBS-61 a child logger's fields set later are read as those of a log call", () => {
  const entry = record((logger) => {
    const child = logger.child({});
    child.setBindings({ ctx: { failed: failure() } });
    child.error('x');
  });

  expect(entry).toMatchObject({ ctx: { failed: SUMMARY } });
});

test('OBS-56 a log call whose line the logger cannot make leaves a fixed line', () => {
  const entry = record((logger) => {
    logger
      .child({}, { serializers: { field: unreadable } })
      .info({ field: 1 }, 'kept');
  });

  expect(entry).toMatchObject({ msg: 'log record could not be written' });
});

test('OBS-56 a line below the level reads nothing of what it is given', () => {
  const read = vi.fn();
  const fields = Object.defineProperty({}, 'bad', {
    enumerable: true,
    get: read,
  });

  createLogger({ serviceName: 's' }, setup().destination).debug(fields);

  expect(read).not.toHaveBeenCalled();
});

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
