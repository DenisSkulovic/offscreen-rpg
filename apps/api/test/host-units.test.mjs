// The host's own units, each over stand-ins: no socket, signal, file or server.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConnectionDrain } from '../dist/src/host/connection-drain.state.js';
import { ProcessEndClient } from '../dist/src/host/process-end.client.js';
import { StoryRuntimeService } from '../dist/src/host/story-runtime/story-runtime.service.js';
import { StoryHintsClient } from '../dist/src/host/story-runtime/story-hints.client.js';
import { CheckoutFilesClient } from '../dist/src/host/local-admin/checkout-files.client.js';

const logger = (lines) => ({
  info: (message) => lines.push(message),
  warn: (message) => lines.push(message),
  error: (message) => lines.push(message),
});

test('API-58 a drain closes an idle connection at once and a busy one after its last response', async () => {
  const server = new EventEmitter();
  let closed = false;
  server.close = () => ((closed = true), server);
  new ConnectionDrain(server).watch();
  const socket = () =>
    Object.assign(new EventEmitter(), {
      ended: false,
      end() {
        this.ended = true;
      },
    });
  const [idle, busy] = [socket(), socket()];
  server.emit('connection', idle);
  server.emit('connection', busy);
  const response = Object.assign(new EventEmitter(), {
    headersSent: false,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
  });
  server.emit('request', { socket: busy }, response);
  server.close();
  assert.ok(closed);
  assert.deepEqual([idle.ended, busy.ended], [true, false]);
  assert.deepEqual(response.headers, { connection: 'close' });
  response.emit('close');
  assert.equal(busy.ended, true);
});

test('API-60 either stop signal is taken once, and a stop that rejects exits nonzero', async (t) => {
  const handlers = {};
  t.mock.method(process, 'once', (event, handler) => {
    handlers[event] = handler;
    return process;
  });
  const exited = new EventEmitter();
  t.mock.method(process, 'exit', (code) => exited.emit('exit', code));
  t.mock.method(process.stdout, 'write', (_text, written) => written());
  try {
    new ProcessEndClient().onStopSignal(async () => {
      throw new Error('not stopped');
    });
    const exit = once(exited, 'exit');
    handlers.SIGTERM();
    assert.deepEqual(await exit, [1]);
  } finally {
    t.mock.restoreAll();
    process.exitCode = 0;
  }
  assert.deepEqual(Object.keys(handlers), ['SIGTERM', 'SIGINT']);
});

test('API-4 without story settings nothing is opened', async () => {
  const story = new StoryRuntimeService(logger([]));
  assert.deepEqual(await story.open({}, undefined, {}), {});
});

test('API-74 a hint is content-free and its failure is swallowed', async () => {
  const published = [];
  const redis = {
    publish: async (...sent) => {
      published.push(sent);
      throw new Error('redis is down');
    },
  };
  const lines = [];
  await new StoryHintsClient(redis, logger(lines)).publishHint('s1');
  assert.deepEqual(published, [['story:s1:hint', '1']]);
  assert.deepEqual(lines, []);
});

test('API-67 the checkout is the folder that holds apps/', async () => {
  assert.equal(
    new CheckoutFilesClient().checkout,
    fileURLToPath(new URL('../../../', import.meta.url)),
  );
});
