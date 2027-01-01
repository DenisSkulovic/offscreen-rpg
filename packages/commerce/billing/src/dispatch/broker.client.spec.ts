import { expect, test } from 'vitest';
import { BillingBrokerClient } from './broker.client.js';
import { toEventMessage } from './dispatch-message.mapper.js';
import type { BrokerConnection, PublishChannel } from './dispatch.types.js';

interface ReturnedMessage {
  readonly properties: { readonly messageId?: unknown };
}
type Listener = (message: ReturnedMessage) => void;

const NOTHING: ReturnedMessage = { properties: {} };

/** The library as the client takes it: each channel answers each publish as the case says. */
function broker(answer: 'ack' | 'nack' | 'return' = 'ack') {
  const link = new Map<string, () => void>();
  const channels: Map<string, Listener>[] = [];
  let setUp: (connection: BrokerConnection) => Promise<void> = () =>
    Promise.resolve();
  let closes = 0;
  const connection: BrokerConnection = {
    createConfirmChannel: () => {
      const on = new Map<string, Listener>();
      channels.push(on);
      const channel: PublishChannel = {
        on: (event: string, listener: Listener) => on.set(event, listener),
        publish: (_exchange, _key, _content, options, confirmed) => {
          setImmediate(() => {
            if (answer === 'return') {
              const messageId: unknown = options?.messageId;
              on.get('return')?.({ properties: { messageId } });
            }
            confirmed?.(answer === 'nack' ? new Error('nack') : null, {});
          });
          return true;
        },
      };
      return Promise.resolve(channel);
    },
  };
  const client = new BillingBrokerClient((_url, options) => {
    setUp = options.recovery.setup;
    return Promise.resolve({
      on: (event: string, listener: () => void) => link.set(event, listener),
      close: () => {
        closes += 1;
        return Promise.resolve();
      },
    });
  });
  client.open('amqp://api:secret@broker/billing');
  return {
    client,
    channels,
    connect: () => setUp(connection),
    lose: () => link.get('disconnect')?.(),
    closeChannel: () => channels.at(-1)?.get('close')?.(NOTHING),
    listens: (event: string) => link.has(event),
    closes: () => closes,
  };
}

function publish(client: BillingBrokerClient): Promise<void> {
  return client.publish(toEventMessage('evt_1'));
}

test('BIL-200 BIL-204 without a connection a publish fails at once and nothing is kept', async () => {
  const { client, channels, connect, lose } = broker();
  await expect(publish(client)).rejects.toThrow('No connection');
  await connect();
  expect(channels).toHaveLength(0);

  await publish(client);
  lose();

  await expect(publish(client)).rejects.toThrow('No connection');
});

test('BIL-199 publishes share one channel, and a channel that closed is replaced', async () => {
  const { client, channels, connect, closeChannel } = broker();
  await connect();
  await Promise.all([publish(client), publish(client)]);
  expect(channels).toHaveLength(1);

  closeChannel();
  await publish(client);

  expect(channels).toHaveLength(2);
});

test.each([
  { answer: 'nack' as const, failure: 'refused' },
  { answer: 'return' as const, failure: 'could not route' },
])(
  'BIL-200 a publish that the broker answers with $answer fails',
  async ({ answer, failure }) => {
    const { client, connect } = broker(answer);
    await connect();

    await expect(publish(client)).rejects.toThrow(failure);
  },
);

test('BIL-204 errors of the connection and of a channel have a listener, and close reaches the library', async () => {
  const { client, channels, connect, listens, closes } = broker();
  await connect();
  await publish(client);

  expect(listens('error')).toBe(true);
  expect(channels[0]?.has('error')).toBe(true);
  await client.close();
  expect(closes()).toBe(1);
});
