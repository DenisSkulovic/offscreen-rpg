import type { ConfirmChannel } from 'amqplib';

/** One message as it is published. */
export interface EventMessage {
  readonly exchange: string;
  readonly routingKey: string;
  readonly content: Buffer;
  readonly options: {
    readonly mandatory: true;
    readonly persistent: true;
    readonly messageId: string;
    readonly contentType: string;
  };
}

/** What the client takes of the library's confirm channel. */
export interface PublishChannel {
  readonly on: ((event: 'error' | 'close', listener: () => void) => unknown) &
    /** A `mandatory` message that the broker could not route, ahead of its confirmation. */
    ((
      event: 'return',
      listener: (message: {
        readonly properties: { readonly messageId?: unknown };
      }) => void,
    ) => unknown);
  readonly publish: ConfirmChannel['publish'];
}

/** What the client takes of one connection of the library. */
export interface BrokerConnection {
  readonly createConfirmChannel: () => Promise<PublishChannel>;
}

/** What the client takes of the library's recovering connection. */
export interface BrokerLink {
  readonly on: (event: 'disconnect' | 'error', listener: () => void) => unknown;
  readonly close: () => Promise<void>;
}

/** The library's `connect` with its recovery. */
export type ConnectBroker = (
  url: string,
  options: {
    readonly timeout: number;
    readonly recovery: {
      readonly waitForConnect: false;
      readonly maxDelay: number;
      readonly setup: (connection: BrokerConnection) => Promise<void>;
    };
  },
) => Promise<BrokerLink>;
