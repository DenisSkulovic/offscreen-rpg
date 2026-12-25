import { expect, test, vi } from 'vitest';

import { CommandClient } from './command.client.js';

const URL = 'redis://cache:pw@redis.test:6379';

function setup({
  report = () => undefined,
}: { report?: () => undefined } = {}) {
  return { client: new CommandClient(URL, report).createDisconnected() };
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

test('CA-9 CA-28 every error event calls the reporter with no arguments, also after the reporter threw', () => {
  const report = vi.fn((): undefined => {
    throw new Error('reporter failure');
  });
  const { client } = setup({ report });

  client.emit('error', new Error('SDK-SECRET redis://u:p@h'));
  client.emit('error', new Error('again'));

  expect(report.mock.calls).toStrictEqual([[], []]);
});
