// What the AMQP source takes from the client of the broker and from the role that reads its queue.

export interface QueueMessage {
  readonly content: Buffer;
  readonly fields: { readonly deliveryTag: number };
  readonly properties: {
    readonly headers?: Readonly<Record<string, unknown>> | undefined;
  };
}

/** A channel of the broker, in the calls the source makes on it. */
export interface QueueChannel {
  on(event: 'error' | 'close', listener: () => void): unknown;
  prefetch(count: number): Promise<unknown>;
  /** `null` says that the broker cancelled the consumer. */
  consume(
    queue: string,
    onMessage: (message: QueueMessage | null) => void,
    options: { readonly noAck: false },
  ): Promise<{ readonly consumerTag: string }>;
  cancel(consumerTag: string): Promise<unknown>;
  ack(message: QueueMessage): void;
  reject(message: QueueMessage, requeue: boolean): void;
  close(): Promise<unknown>;
}

export interface BrokerConnection {
  createChannel(): Promise<QueueChannel>;
}

/** The connection that outlives the loss of its connections, each set up anew. */
export interface BrokerLink {
  on(
    event: 'disconnect' | 'connect' | 'error' | 'reconnect-failed',
    listener: () => void,
  ): unknown;
  close(): Promise<void>;
}

export interface AmqpQueueSettings {
  readonly url: string;
  readonly queue: string;
  /** Messages in hand at once. */
  readonly prefetch: number;
  readonly drainMs: number;
  /** What messages in hand get after the drain deadline. */
  readonly cancelMs: number;
}

/** What a role gives its queue: how it reads a message and does the work of one. */
export interface QueueWorkload {
  readonly unitKind: string;
  /** The unit a message asks for, or `undefined` for a message the role cannot read. */
  readonly findUnitId: (body: Buffer) => string | undefined;
  /** Returns once the message is done with; throws for it to be offered again. */
  readonly settle: (unitId: string) => Promise<void>;
  /** Rejects while a dependency without which no unit can succeed cannot be reached. */
  readonly checkDependencies: () => Promise<void>;
  readonly report: (message: string) => void;
}
