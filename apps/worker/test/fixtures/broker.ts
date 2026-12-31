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
  let closed: () => void = () => undefined;
  let loseInConsume = false;
  let held = false;
  let setUp: (connection: BrokerConnection) => Promise<void> = () =>
    Promise.resolve();
  let tag = 0;
  const channel: QueueChannel = {
    on: (event, listener) => {
      if (event === 'error') {
        fail = listener;
      } else {
        closed = listener;
      }
    },
    prefetch: (count) => {
      events.push(`prefetch ${String(count)}`);
      return Promise.resolve();
    },
    consume: (queue, listener) => {
      onMessage = listener;
      tag += 1;
      events.push(`consume ${queue}`);
      if (loseInConsume) {
        // As the library does for a connection still in its set-up: the channel closes and the
        // call is refused, without a `disconnect`.
        loseInConsume = false;
        closed();
        return Promise.reject(new Error('Channel closed'));
      }
      if (held) {
        return new Promise(() => undefined);
      }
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
    holdConsume: () => {
      held = true;
    },
    restoreAndLoseDuringConsume: async () => {
      loseInConsume = true;
      await setUp(connection);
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
