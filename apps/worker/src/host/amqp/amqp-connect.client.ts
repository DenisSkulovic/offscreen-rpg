// The one call to the client library of the broker.
import { connect } from 'amqplib';
import type { BrokerConnection, BrokerLink } from './amqp.types.js';

/** How long one attempt to connect may take. */
const CONNECT_TIMEOUT_MS = 10_000;
/** The longest wait between two attempts, so that a broker that is back is found soon. */
const MAX_RECONNECT_DELAY_MS = 5_000;

export class AmqpConnectClient {
  /**
   * Connects, and runs `setup` on this connection and on each one that replaces it. The first one
   * fails at once; a lost one is tried again without end.
   */
  async connect(
    url: string,
    setup: (connection: BrokerConnection) => Promise<void>,
  ): Promise<BrokerLink> {
    return await connect(url, {
      timeout: CONNECT_TIMEOUT_MS,
      recovery: {
        initialMaxRetries: 0,
        maxDelay: MAX_RECONNECT_DELAY_MS,
        setup,
      },
    });
  }
}
