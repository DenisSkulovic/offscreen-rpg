// The one call to the client library of the broker.
import { connect } from 'amqplib';
import type {
  BrokerConnection,
  BrokerLink,
  ConnectBroker,
  EventMessage,
  PublishChannel,
} from './dispatch.types.js';

/** How long one attempt to connect may take. */
const CONNECT_TIMEOUT_MS = 5000;
/** The longest wait between two attempts, so that a broker that is back is found soon. */
const MAX_RECONNECT_DELAY_MS = 5000;

/** The publishing connection to the broker and its confirm channel. */
export class BillingBrokerClient {
  private link: Promise<BrokerLink> | undefined;
  /** Unset while there is no connection, so that nothing waits for one. */
  private connection: BrokerConnection | undefined;
  private channel: Promise<PublishChannel> | undefined;
  /** What each publish that waits for its confirmation does with the id of a returned message. */
  private readonly unconfirmed = new Set<(returnedId: unknown) => void>();

  constructor(private readonly connectTo: ConnectBroker = connect) {}

  /** Connects in the background, and again after every loss, without end (BIL-204). */
  open(url: string): void {
    this.link = this.connectTo(url, {
      timeout: CONNECT_TIMEOUT_MS,
      recovery: {
        waitForConnect: false,
        maxDelay: MAX_RECONNECT_DELAY_MS,
        setup: (connection) => {
          this.keep(connection);
          return Promise.resolve();
        },
      },
    }).then((link) => this.watch(link));
  }

  /** Ends once the broker has confirmed the message, and fails if it could not route it. */
  async publish(message: EventMessage): Promise<void> {
    const channel = await this.openChannel();
    const returned: unknown[] = [];
    const noteReturn = (returnedId: unknown): void => {
      returned.push(returnedId);
    };
    this.unconfirmed.add(noteReturn);
    try {
      await this.confirm(channel, message);
    } finally {
      this.unconfirmed.delete(noteReturn);
    }
    if (returned.includes(message.options.messageId)) {
      throw new Error('The broker could not route the message');
    }
  }

  /** Closing again changes nothing: the library returns the same close. */
  async close(): Promise<void> {
    this.connection = undefined;
    const link = await this.link;
    await link?.close();
  }

  private keep(connection: BrokerConnection): void {
    this.connection = connection;
    this.channel = undefined;
  }

  private watch(link: BrokerLink): BrokerLink {
    link.on('disconnect', () => {
      this.connection = undefined;
      this.channel = undefined;
    });
    // Without a listener, the library ends the process.
    link.on('error', () => undefined);
    return link;
  }

  /** The channel of this connection, opened by the first publish and again after it closed. */
  private async openChannel(): Promise<PublishChannel> {
    const { connection } = this;
    if (connection === undefined) {
      throw new Error('No connection to the broker');
    }
    this.channel ??= this.createChannel(connection).catch((error: unknown) => {
      this.channel = undefined;
      throw error;
    });
    return await this.channel;
  }

  private async createChannel(
    connection: BrokerConnection,
  ): Promise<PublishChannel> {
    const channel = await connection.createConfirmChannel();
    // Its `close` follows; without a listener, the error ends the process.
    channel.on('error', () => undefined);
    channel.on('close', () => {
      this.channel = undefined;
    });
    channel.on('return', ({ properties }) => {
      for (const noteReturn of this.unconfirmed) {
        noteReturn(properties.messageId);
      }
    });
    return channel;
  }

  private async confirm(
    channel: PublishChannel,
    { exchange, routingKey, content, options }: EventMessage,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      // The instrumentation writes the trace into the options it is given.
      channel.publish(
        exchange,
        routingKey,
        content,
        { ...options },
        (error) => {
          if (error === null || error === undefined) {
            resolve();
          } else {
            reject(new Error('The broker refused the message'));
          }
        },
      );
    });
  }
}
