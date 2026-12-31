// A broker of a case's own, as the AMQP source takes its client: what the source does to it is
// recorded, and the case delivers the messages and loses the connection.
import type {
  BrokerConnection,
  BrokerLink,
  QueueChannel,
  QueueMessage,
} from '../../src/host/amqp/amqp.types.js';

export function fakeBroker() {
  const events: string[] = [];
  const listeners = new Map<string, () => void>();
  let onMessage: (message: QueueMessage | null) => void = () => undefined;
  let fail: () => void = () => undefined;
  let setUp: (connection: BrokerConnection) => Promise<void> = () =>
    Promise.resolve();
  let tag = 0;
  const channel: QueueChannel = {
    on: (_event, listener) => {
      fail = listener;
    },
    prefetch: (count) => {
      events.push(`prefetch ${String(count)}`);
      return Promise.resolve();
    },
    consume: (queue, listener) => {
      onMessage = listener;
      tag += 1;
      events.push(`consume ${queue}`);
      return Promise.resolve({ consumerTag: `c${String(tag)}` });
    },
    cancel: (consumerTag) => {
      events.push(`cancel ${consumerTag}`);
      return Promise.resolve();
    },
    ack: (message) => {
      events.push(`ack ${String(message.fields.deliveryTag)}`);
    },
    reject: (message, requeue) => {
      events.push(
        `reject ${String(message.fields.deliveryTag)} ${requeue ? 'requeue' : 'drop'}`,
      );
    },
    close: () => {
      events.push('channel closed');
      return Promise.resolve();
    },
  };
  const link: BrokerLink = {
    on: (event, listener) => {
      listeners.set(event, listener);
    },
    close: () => {
      events.push('connection closed');
      return Promise.resolve();
    },
  };
  const connection: BrokerConnection = {
    createChannel: () => Promise.resolve(channel),
  };
  let delivered = 0;
  return {
    events,
    client: {
      connect: async (
        url: string,
        setup: (connection: BrokerConnection) => Promise<void>,
      ) => {
        events.push(`connect ${url}`);
        setUp = setup;
        await setup(connection);
        return link;
      },
    },
    /** Delivers a message and returns its tag. */
    deliver: (body: string, headers: Record<string, unknown> = {}) => {
      delivered += 1;
      onMessage({
        content: Buffer.from(body),
        fields: { deliveryTag: delivered },
        properties: { headers },
      });
      return delivered;
    },
    cancelledByBroker: () => {
      onMessage(null);
    },
    channelClosedByBroker: () => {
      fail();
    },
    lose: () => listeners.get('disconnect')?.(),
    restore: async () => {
      await setUp(connection);
      listeners.get('connect')?.();
    },
  };
}
