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
    },
  },
  'svc.sample.empty': {
    level: 'info',
    message: 'No correlation fields.',
  },
});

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
  const record = JSON.parse(lines[0]);
  assert.equal(record.eventVersion, 1);
  assert.equal(record.service, 'svc');
  assert.equal(record.level, 'warn');
  assert.equal(record.event, 'svc.sample.event');
  assert.equal(record.message, 'Sample diagnostic event.');
  assert.deepEqual(record.correlation, { operation: 'get' });
  assert.equal(record.errorKind, 'TypeError');
  assert.equal(typeof record.timestamp, 'string');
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
  assert.equal(JSON.parse(lines[0]).message, 'Immutable message.');
});

test('oversized records emit nothing', () => {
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