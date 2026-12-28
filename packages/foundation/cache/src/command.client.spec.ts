import { ErrorReply, SocketTimeoutError } from 'redis';
import { expect, test, vi } from 'vitest';

import { CommandClient } from './command.client.js';

const URL = 'redis://cache:pw@redis.test:6379';

function setup({
  report = () => undefined,
}: { report?: () => undefined } = {}) {
  return { client: new CommandClient(URL, report).createDisconnected() };
}

/** A client whose connecting is answered here, as open and as ready as the case says. */
function watched({ report = (_word: unknown): undefined => undefined } = {}) {
  const reporter = vi.fn(report);
  const client = new CommandClient(URL, reporter).createDisconnected();
  const state = { open: true, ready: false };
  vi.spyOn(client, 'isOpen', 'get').mockImplementation(() => state.open);
  vi.spyOn(client, 'isReady', 'get').mockImplementation(() => state.ready);
  const destroy = vi.spyOn(client, 'destroy').mockImplementation(() => {
    state.open = false;
    state.ready = false;
    client.emit('end');
  });
  const connect = vi.spyOn(client, 'connect').mockImplementation(() => {
    state.open = true;
    return Promise.resolve(client);
  });
  const becomeReady = () => {
    state.ready = true;
    client.emit('ready');
  };
  const words = (): unknown[] => reporter.mock.calls.flat();
  return { client, state, destroy, connect, becomeReady, words };
}

test('CA-5 creating a client opens no connection', () => {
  const { client } = setup();

  expect(client.options.url).toBe(URL);
  expect(client.isOpen).toBe(false);
  expect(client.isReady).toBe(false);
});

test('CA-6 CA-7 CA-20 a command has a deadline also once it is sent, and none waits offline or without bound', () => {
  const { client } = setup();

  expect(client.options).toMatchObject({
    disableOfflineQueue: true,
    commandOptions: { timeout: 100, rejectInFlight: true },
    commandsQueueMaxLength: 256,
  });
});

test.each([
  { retries: 0, random: 0, delay: 50 },
  { retries: 0, random: 0.9999, delay: 249 },
  { retries: 1, random: 0, delay: 100 },
  { retries: 5, random: 0, delay: 1600 },
  { retries: 5, random: 0.5, delay: 1700 },
  { retries: 6, random: 0, delay: 2000 },
  { retries: 1000, random: 0, delay: 2000 },
  { retries: 1000, random: 0.9999, delay: 2199 },
])(
  'CA-22 after $retries failures and with a draw of $random, the next attempt waits $delay ms',
  ({ retries, random, delay }) => {
    const { client } = setup();
    vi.spyOn(Math, 'random').mockReturnValue(random);

    const strategy = client.options.socket?.reconnectStrategy;

    expect(strategy).toBeTypeOf('function');
    expect(
      typeof strategy === 'function' && strategy(retries, new Error('dropped')),
    ).toBe(delay);
  },
);

test('CA-9 an error of a ready or an ended connection reports nothing, and an outage is reported once', () => {
  const { client, state, becomeReady, words } = watched();
  becomeReady();
  client.emit('error', new Error('one ping failed'));
  const whileReady = words();

  state.ready = false;
  client.emit('error', new Error('SDK-SECRET redis://u:p@h'));
  client.emit('error', new Error('again'));
  becomeReady();
  state.open = false;
  state.ready = false;
  client.emit('error', new Error('rejected by destroy'));

  expect(whileReady).toStrictEqual([]);
  expect(words()).toStrictEqual(['lost', 'restored']);
});

test('CA-47 CA-58 a ready connection with no answered ping for 30 s is given up and opened again, as silent', () => {
  vi.useFakeTimers();
  const { destroy, connect, becomeReady, words } = watched();
  becomeReady();

  vi.advanceTimersByTime(29_999);
  const before = destroy.mock.calls.length;
  vi.advanceTimersByTime(1);

  expect(before).toBe(0);
  expect(destroy.mock.calls).toHaveLength(1);
  expect(connect.mock.calls).toHaveLength(1);
  expect(words()).toStrictEqual(['silent']);
});

test('CA-58 the two pings are 10 s apart, and the idle limit of the socket is 30 s', () => {
  const { client } = setup();

  expect(client.options.pingInterval).toBe(10_000);
  expect(client.options.socket?.socketTimeout).toBe(30_000);
});

test('CA-47 each answered ping starts the idle limit anew', () => {
  vi.useFakeTimers();
  const { client, destroy, becomeReady } = watched();
  becomeReady();

  vi.advanceTimersByTime(20_000);
  client.emit('ping-interval', 'PONG');
  vi.advanceTimersByTime(29_999);
  const before = destroy.mock.calls.length;
  vi.advanceTimersByTime(1);

  expect(before).toBe(0);
  expect(destroy.mock.calls).toHaveLength(1);
});

test.each(['reconnecting', 'end'])(
  'CA-47 after %s no connection is left to be given up',
  (event) => {
    vi.useFakeTimers();
    const { client, destroy, connect, becomeReady } = watched();
    becomeReady();

    client.emit(event);
    vi.advanceTimersByTime(60_000);

    expect(destroy.mock.calls.length + connect.mock.calls.length).toBe(0);
  },
);

test('CA-47 a connection given up once is left alone, also when its error arrives late', () => {
  vi.useFakeTimers();
  const { client, destroy, becomeReady, words } = watched();
  becomeReady();

  vi.advanceTimersByTime(30_000);
  client.emit('error', new Error('the old ping, rejected'));
  vi.advanceTimersByTime(60_000);

  expect(destroy.mock.calls).toHaveLength(1);
  expect(words()).toStrictEqual(['silent']);
});

test('CA-47 a reporter that ends the client has the last word: nothing opens it again', () => {
  vi.useFakeTimers();
  let end = (): void => undefined;
  const { client, state, becomeReady } = watched({
    report: (): undefined => {
      end();
    },
  });
  end = () => {
    client.destroy();
  };
  becomeReady();

  vi.advanceTimersByTime(30_000);

  expect(state.open).toBe(false);
});

test.each([
  { cause: 'unreachable', ready: false, error: new Error('ECONNREFUSED') },
  { cause: 'rejected', ready: false, error: new ErrorReply('WRONGPASS') },
  { cause: 'silent', ready: false, error: new SocketTimeoutError(30_000) },
  { cause: 'lost', ready: true, error: new Error('closed') },
  { cause: 'lost', ready: true, error: new ErrorReply('LOADING') },
  { cause: 'silent', ready: true, error: new SocketTimeoutError(30_000) },
])(
  'CA-59 a connection (ready before: $ready) failing with $error.message is $cause',
  ({ cause, ready, error }) => {
    const { client, state, becomeReady, words } = watched();
    [becomeReady].slice(0, Number(ready)).forEach((become) => {
      become();
    });
    state.ready = false;

    client.emit('error', error);

    expect(words()).toStrictEqual([cause]);
  },
);

test('CA-9 CA-59 a failure of another kind before the return is the same outage, under its first cause', () => {
  const { client, state, becomeReady, words } = watched();
  becomeReady();
  state.ready = false;

  client.emit('error', new Error('closed'));
  client.emit('error', new ErrorReply('WRONGPASS'));

  expect(words()).toStrictEqual(['lost']);
});

test('CA-28 a reporter that throws is not heard of, and is told the end too', () => {
  const { client, becomeReady, words } = watched({
    report: (): undefined => {
      throw new Error('reporter failure');
    },
  });

  client.emit('error', new Error('closed'));
  becomeReady();

  expect(words()).toStrictEqual(['unreachable', 'restored']);
});
