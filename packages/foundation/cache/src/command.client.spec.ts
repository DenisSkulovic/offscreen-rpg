import { ErrorReply, TimeoutError, TimeoutReadError } from 'redis';
import { expect, test, vi } from 'vitest';

import { CommandClient } from './command.client.js';
import type { RedisReport } from './connection-report.state.js';

const URL = 'redis://cache:pw@redis.test:6379';

function setup({
  report = () => undefined,
}: { report?: () => undefined } = {}) {
  return { client: new CommandClient(URL, report).createDisconnected() };
}

/** A client whose connecting is answered here, as open and as ready as the case says. */
function watched({
  report = (_word: RedisReport): undefined => undefined,
} = {}) {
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
  /** The ping that proves life, and the options it was sent with. */
  const answer = vi.fn((): Promise<string> => new Promise(() => undefined));
  const options = vi.spyOn(client, 'withCommandOptions');
  options.mockImplementation(() => client);
  vi.spyOn(client, 'ping').mockImplementation(answer);
  const becomeReady = () => {
    state.ready = true;
    client.emit('ready');
  };
  const words = () => reporter.mock.calls.flat();
  return {
    client,
    state,
    destroy,
    connect,
    answer,
    options,
    becomeReady,
    words,
  };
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

test('CA-47 CA-58 every 10 s a ping is sent that may wait the whole idle limit of 30 s', async () => {
  vi.useFakeTimers();
  const { answer, options, becomeReady } = watched();
  becomeReady();

  await vi.advanceTimersByTimeAsync(9999);
  const early = answer.mock.calls.length;
  await vi.advanceTimersByTimeAsync(1);

  expect(early).toBe(0);
  expect(answer.mock.calls).toHaveLength(1);
  expect(options.mock.calls).toStrictEqual([
    [{ timeout: 30_000, rejectInFlight: true }],
  ]);
});

test('CA-58 the two pings are 10 s apart, and the idle limit of the socket is 30 s', () => {
  const { client } = setup();

  expect(client.options.pingInterval).toBe(10_000);
  expect(client.options.socket?.socketTimeout).toBe(30_000);
});

test.each<{ when: string; error: Error }>([
  { when: 'once sent', error: new TimeoutReadError(30_000) },
  { when: 'before it is sent', error: new TimeoutError('waiting') },
])(
  'CA-47 a ping that gets no answer in time, $when, ends the connection and opens it again, as silent',
  async ({ error }) => {
    vi.useFakeTimers();
    const { answer, destroy, connect, becomeReady, words } = watched();
    answer.mockRejectedValue(error);
    becomeReady();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(destroy.mock.calls).toHaveLength(1);
    expect(connect.mock.calls).toHaveLength(1);
    expect(words()).toStrictEqual(['silent']);
  },
);

test.each([
  { answer: 'a reply', give: () => Promise.resolve('PONG') },
  {
    answer: 'a refusal',
    give: () => Promise.reject(new ErrorReply('NOPERM')),
  },
  {
    answer: 'no room for it',
    give: () => Promise.reject(new Error('The queue is full')),
  },
])(
  'CA-47 after $answer the connection stays, and the next ping follows',
  async ({ give }) => {
    vi.useFakeTimers();
    const { answer, destroy, becomeReady } = watched();
    answer.mockImplementation(give);
    becomeReady();

    await vi.advanceTimersByTimeAsync(20_000);

    expect(answer.mock.calls).toHaveLength(2);
    expect(destroy.mock.calls).toHaveLength(0);
  },
);

test.each(['reconnecting', 'end'])(
  'CA-47 after %s no ping is sent and nothing is given up',
  async (event) => {
    vi.useFakeTimers();
    const { client, answer, destroy, becomeReady } = watched();
    becomeReady();

    client.emit(event);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(answer.mock.calls.length + destroy.mock.calls.length).toBe(0);
  },
);

test('CA-47 a ping of a connection that was lost meanwhile ends nothing', async () => {
  vi.useFakeTimers();
  const { state, answer, destroy, becomeReady } = watched();
  answer.mockImplementation(() => {
    state.ready = false;
    return Promise.reject(new TimeoutReadError(30_000));
  });
  becomeReady();

  await vi.advanceTimersByTimeAsync(60_000);

  expect(answer.mock.calls).toHaveLength(1);
  expect(destroy.mock.calls).toHaveLength(0);
});

test('CA-47 a connection given up once is left alone, also when its error arrives late', async () => {
  vi.useFakeTimers();
  const { client, answer, destroy, becomeReady, words } = watched();
  answer.mockRejectedValue(new TimeoutReadError(30_000));
  becomeReady();

  await vi.advanceTimersByTimeAsync(10_000);
  client.emit('error', new Error('the old ping, rejected'));
  await vi.advanceTimersByTimeAsync(60_000);

  expect(destroy.mock.calls).toHaveLength(1);
  expect(words()).toStrictEqual(['silent']);
});

test('CA-47 a reporter that ends the client has the last word: nothing opens it again', async () => {
  vi.useFakeTimers();
  let end = (): void => undefined;
  const { client, state, answer, becomeReady } = watched({
    report: (): undefined => {
      end();
    },
  });
  end = () => {
    client.destroy();
  };
  answer.mockRejectedValue(new TimeoutReadError(30_000));
  becomeReady();

  await vi.advanceTimersByTimeAsync(10_000);

  expect(state.open).toBe(false);
});
