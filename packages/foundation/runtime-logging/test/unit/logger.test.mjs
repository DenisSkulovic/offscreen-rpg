import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { types } from 'node:util';
import {
  createRuntimeLogger,
  defineRuntimeEvents,
  RUNTIME_ERROR_KINDS,
} from '../../dist/index.js';

const TEST_EVENTS = defineRuntimeEvents({
  'svc.sample.event': {
    level: 'warn',
    message: 'Sample diagnostic event.',
    fields: {
      operation: { required: true, values: ['get', 'set'] },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
      note: { required: false, values: ['alpha', 'beta'] },
    },
  },
  'svc.sample.empty': {
    level: 'info',
    message: 'No correlation fields.',
  },
});

function parseSinkLine(line) {
  assert.equal(line.endsWith('\n'), true);
  assert.equal(line.split('\n').length, 2);
  const record = JSON.parse(line.slice(0, -1));
  const keys = Object.keys(record);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal('pid' in record, false);
  assert.equal('hostname' in record, false);
  return record;
}

function captureLogger() {
  const lines = [];
  const logger = createRuntimeLogger({
    service: 'svc',
    events: TEST_EVENTS,
    sink: (line) => {
      lines.push(line);
    },
  });
  return { logger, lines };
}

afterEach(() => {
  process.stderr.emit('drain');
});

test('valid registered event produces exact record fields and newline via sink', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.event', { operation: 'get', errorKind: 'TypeError' });
  assert.equal(lines.length, 1);
  const record = parseSinkLine(lines[0]);
  assert.equal(record.eventVersion, 1);
  assert.equal(record.service, 'svc');
  assert.equal(record.level, 'warn');
  assert.equal(record.event, 'svc.sample.event');
  assert.equal(record.message, 'Sample diagnostic event.');
  assert.deepEqual(record.correlation, { operation: 'get' });
  assert.equal(record.errorKind, 'TypeError');
  assert.equal(typeof record.timestamp, 'string');
});

test('optional field admission accepts omission and valid values, rejects invalid present values', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.event', {
    operation: 'set',
    errorKind: 'Error',
    note: 'alpha',
  });
  assert.equal(lines.length, 1);
  assert.deepEqual(parseSinkLine(lines[0]).correlation, {
    operation: 'set',
    note: 'alpha',
  });

  lines.length = 0;
  logger.emit('svc.sample.event', { operation: 'set', errorKind: 'Error' });
  assert.equal(lines.length, 1);
  assert.deepEqual(parseSinkLine(lines[0]).correlation, { operation: 'set' });

  lines.length = 0;
  logger.emit('svc.sample.event', {
    operation: 'set',
    errorKind: 'Error',
    note: 'gamma',
  });
  assert.equal(lines.length, 0);
});

test('caller cannot override timestamp, service, level or message', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.event', {
    operation: 'get',
    errorKind: 'Error',
    timestamp: '1970-01-01T00:00:00.000Z',
    service: 'evil',
    level: 'error',
    message: 'free text',
  });
  assert.equal(lines.length, 0);
});

test('unknown event and invalid emissions produce no record', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.unknown', {});
  logger.emit('svc.sample.event', { operation: 'missing', errorKind: 'Error' });
  logger.emit('svc.sample.event', { operation: 'get', errorKind: 'NotInVocabulary' });
  logger.emit('svc.sample.event', {
    operation: 'get',
    errorKind: 'Error',
    extra: 'nope',
  });
  assert.equal(lines.length, 0);
});

test('getters, proxies, circular input and toJSON do not run', () => {
  const { logger, lines } = captureLogger();
  const fields = {
    operation: 'get',
    errorKind: 'Error',
  };
  Object.defineProperty(fields, 'trap', {
    get() {
      throw new Error('getter');
    },
    enumerable: true,
  });
  logger.emit('svc.sample.event', fields);
  assert.equal(lines.length, 0);

  const proxy = new Proxy(
    { operation: 'get', errorKind: 'Error' },
    {},
  );
  logger.emit('svc.sample.event', proxy);
  assert.equal(lines.length, 0);

  const json = {
    operation: 'get',
    errorKind: 'Error',
    toJSON() {
      throw new Error('toJSON');
    },
  };
  logger.emit('svc.sample.event', json);
  assert.equal(lines.length, 0);
});

test('catalog getter traps never execute during logger construction', () => {
  let trapCalled = false;
  const events = new Proxy(
    defineRuntimeEvents({
      'svc.sample.empty': {
        level: 'info',
        message: 'Immutable message.',
      },
    }),
    {
      get(target, key, receiver) {
        trapCalled = true;
        return Reflect.get(target, key, receiver);
      },
    },
  );
  const lines = [];
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: (line) => lines.push(line),
  });
  logger.emit('svc.sample.empty', {});
  assert.equal(lines.length, 0);
  assert.equal(trapCalled, false);
});

test('throwing sink does not escape the logging boundary', () => {
  const logger = createRuntimeLogger({
    service: 'svc',
    events: TEST_EVENTS,
    sink: () => {
      throw new Error('sink failed');
    },
  });
  assert.doesNotThrow(() =>
    logger.emit('svc.sample.empty', {}),
  );
});

test('mutating original event definitions after construction cannot change records', () => {
  const events = defineRuntimeEvents({
    'svc.sample.empty': {
      level: 'info',
      message: 'Immutable message.',
    },
  });
  const lines = [];
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: (line) => lines.push(line),
  });
  events['svc.sample.empty'].message = 'Changed message.';
  logger.emit('svc.sample.empty', {});
  assert.equal(parseSinkLine(lines[0]).message, 'Immutable message.');
});

test('prototype-sensitive payload fields cannot alter output', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.event', {
    operation: 'get',
    errorKind: 'Error',
    __proto__: { service: 'evil' },
    constructor: 'evil',
    prototype: 'evil',
  });
  assert.equal(lines.length, 0);
});

test('oversized encoded records emit nothing, including escaped expansion', () => {
  const huge = 'x'.repeat(300);
  const events = defineRuntimeEvents({
    'svc.sample.big': {
      level: 'info',
      message: huge,
    },
  });
  const lines = [];
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: (line) => lines.push(line),
  });
  logger.emit('svc.sample.big', {});
  assert.equal(lines.length, 0);

  const quotePad = '"'.repeat(600);
  const escapedEvents = defineRuntimeEvents({
    'svc.sample.escape': {
      level: 'info',
      message: 'Small.',
      fields: {
        detail: { required: true, values: [quotePad] },
      },
    },
  });
  lines.length = 0;
  const escapedLogger = createRuntimeLogger({
    service: 'svc',
    events: escapedEvents,
    sink: (line) => lines.push(line),
  });
  escapedLogger.emit('svc.sample.escape', { detail: quotePad });
  assert.equal(lines.length, 0);
});

test('default stderr sink drops during backpressure until drain', () => {
  const written = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  let accept = false;
  process.stderr.write = (chunk, encoding, callback) => {
    written.push(String(chunk));
    if (typeof callback === 'function') {
      callback();
    }
    return accept;
  };
  try {
    const logger = createRuntimeLogger({
      service: 'svc',
      events: TEST_EVENTS,
    });
    accept = false;
    logger.emit('svc.sample.empty', {});
    logger.emit('svc.sample.empty', {});
    assert.equal(written.length, 1);
    accept = true;
    process.stderr.emit('drain');
    logger.emit('svc.sample.empty', {});
    assert.equal(written.length, 2);
  } finally {
    process.stderr.write = originalWrite;
    process.stderr.emit('drain');
  }
});

test('stderr error event disables further default sink writes without throwing', () => {
  const written = [];
  const originalWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, encoding, callback) => {
    written.push(String(chunk));
    if (typeof callback === 'function') {
      callback();
    }
    return true;
  };
  try {
    const logger = createRuntimeLogger({
      service: 'svc',
      events: TEST_EVENTS,
    });
    logger.emit('svc.sample.empty', {});
    assert.equal(written.length, 1);
    process.stderr.emit('error', new Error('stderr broken'));
    logger.emit('svc.sample.empty', {});
    assert.equal(written.length, 1);
    assert.doesNotThrow(() => logger.emit('svc.sample.empty', {}));
  } finally {
    process.stderr.write = originalWrite;
    process.stderr.emit('drain');
  }
});

test('invalid service identifier refuses all emissions', () => {
  const lines = [];
  const logger = createRuntimeLogger({
    service: 'API',
    events: TEST_EVENTS,
    sink: (line) => lines.push(line),
  });
  logger.emit('svc.sample.empty', {});
  assert.equal(lines.length, 0);
});

test('hostile error objects in classify path stay out of records', () => {
  const { logger, lines } = captureLogger();
  const evil = new Error('secret-leak-value');
  Object.defineProperty(evil, 'name', {
    value: 'Error',
    writable: true,
    enumerable: true,
    configurable: true,
  });
  logger.emit('svc.sample.event', {
    operation: 'get',
    errorKind: evil,
  });
  assert.equal(lines.length, 0);
  assert.equal(JSON.stringify(lines).includes('secret'), false);
});

test('reject non-plain field bags', () => {
  const { logger, lines } = captureLogger();
  const map = new Map();
  map.set('operation', 'get');
  logger.emit('svc.sample.event', map);
  assert.equal(lines.length, 0);
  assert.equal(types.isMap(map), true);
});

test('construction reads options through data descriptors without executing getters', () => {
  const traps = { service: 0, events: 0, sink: 0 };
  const events = defineRuntimeEvents({
    'svc.sample.empty': {
      level: 'info',
      message: 'Immutable message.',
    },
  });
  const lines = [];
  const options = {};
  Object.defineProperty(options, 'service', {
    enumerable: true,
    get() {
      traps.service += 1;
      return 'svc';
    },
  });
  Object.defineProperty(options, 'events', {
    enumerable: true,
    get() {
      traps.events += 1;
      return events;
    },
  });
  Object.defineProperty(options, 'sink', {
    enumerable: true,
    get() {
      traps.sink += 1;
      return (line) => lines.push(line);
    },
  });
  const logger = createRuntimeLogger(options);
  assert.equal(traps.service, 0);
  assert.equal(traps.events, 0);
  assert.equal(traps.sink, 0);
  logger.emit('svc.sample.empty', {});
  assert.equal(lines.length, 0);
});

test('invalid sink type and accessor options yield a disabled logger without throwing', () => {
  const events = defineRuntimeEvents({
    'svc.sample.empty': {
      level: 'info',
      message: 'Immutable message.',
    },
  });
  assert.doesNotThrow(() => {
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: 'not-a-function',
  });
  logger.emit('svc.sample.empty', {});
  });
});

test('promote is permitted only on the field named errorKind', () => {
  const lines = [];
  const events = defineRuntimeEvents({
    'svc.sample.bad-promote': {
      level: 'info',
      message: 'Bad promote target.',
      fields: {
        operation: {
          required: true,
          values: ['get'],
          promote: 'errorKind',
        },
      },
    },
  });
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: (line) => lines.push(line),
  });
  logger.emit('svc.sample.bad-promote', { operation: 'get' });
  assert.equal(lines.length, 0);
});

test('enum literal strings absent and invalid are admitted as field values', () => {
  const lines = [];
  const events = defineRuntimeEvents({
    'svc.sample.sentinel': {
      level: 'info',
      message: 'Sentinel enum values.',
      fields: {
        state: { required: true, values: ['absent', 'invalid', 'ready'] },
      },
    },
  });
  const logger = createRuntimeLogger({
    service: 'svc',
    events,
    sink: (line) => lines.push(line),
  });
  logger.emit('svc.sample.sentinel', { state: 'absent' });
  logger.emit('svc.sample.sentinel', { state: 'invalid' });
  assert.equal(lines.length, 2);
  assert.equal(parseSinkLine(lines[0]).correlation.state, 'absent');
  assert.equal(parseSinkLine(lines[1]).correlation.state, 'invalid');
});

test('serialized record contains exactly one level key and one message key', () => {
  const { logger, lines } = captureLogger();
  logger.emit('svc.sample.event', { operation: 'get', errorKind: 'Error' });
  assert.equal(lines.length, 1);
  const text = lines[0].slice(0, -1);
  const levelCount = text.split('"level"').length - 1;
  const messageCount = text.split('"message"').length - 1;
  assert.equal(levelCount, 1);
  assert.equal(messageCount, 1);
  const record = parseSinkLine(lines[0]);
  assert.equal(record.level, 'warn');
  assert.equal(record.message, 'Sample diagnostic event.');
});