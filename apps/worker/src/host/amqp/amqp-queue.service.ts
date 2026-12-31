// The role's queue of the broker: its connection and consumer, with each message observed as a unit
// and settled by how its handler ended. Not a shared transport interface.
import type { UnitObservationService } from '../observation/unit-observation.service.js';
import type { SourceIdentity } from '../observation/unit.types.js';
import type { AmqpConnectClient } from './amqp-connect.client.js';
import { decideFailedDelivery } from './amqp-delivery.rules.js';
import {
  readMessageContext,
  toMessageUnitIdentity,
} from './amqp-unit.mapper.js';
import type {
  AmqpQueueSettings,
  BrokerConnection,
  BrokerLink,
  QueueChannel,
  QueueMessage,
  QueueWorkload,
} from './amqp.types.js';

/** How often a dependency that stopped the intake is asked again. */
const DEPENDENCY_RECHECK_MS = 2_000;

type State = 'INITIALIZED' | 'RUNNING' | 'STOPPING' | 'STOPPED' | 'FAILED';

export class AmqpQueueService {
  private workload: QueueWorkload | undefined;
  private link: BrokerLink | undefined;
  private channel: QueueChannel | undefined;
  private consumerTag: string | undefined;
  private phase: State = 'INITIALIZED';
  private readonly inHand = new Set<Promise<void>>();
  /** Set while a dependency keeps the intake stopped; resolves once the consumer is cancelled. */
  private paused: Promise<void> | undefined;
  private recheck: NodeJS.Timeout | undefined;
  /** Why the source failed; `takeUnits` rejects with it. */
  private failure: Error | undefined;
  /** Aborted when the drain deadline passed with messages still in hand. */
  private readonly abandoned = new AbortController();
  /** Ends `takeUnits`: with nothing after a drain, with an error when the source failed. */
  private end: (failure: Error | undefined) => void = () => undefined;

  constructor(
    private readonly broker: Pick<AmqpConnectClient, 'connect'>,
    private readonly observations: UnitObservationService,
    private readonly settings: AmqpQueueSettings,
    private readonly role: string,
  ) {}

  /** Connects and prepares a channel, taking no message yet. */
  async open(workload: QueueWorkload): Promise<void> {
    this.workload = workload;
    this.link = await this.broker.connect(this.settings.url, (connection) =>
      this.setUp(connection),
    );
    this.watchConnection(this.link);
    this.watchSource();
  }

  /** Takes messages until a shutdown has drained them, and rejects if the source fails. */
  takeUnits(): Promise<void> {
    const ended = new Promise<void>((resolve, reject) => {
      this.end = (failure) => {
        if (failure === undefined) {
          resolve();
        } else {
          reject(failure);
        }
      };
    });
    this.phase = 'RUNNING';
    this.consume().catch((cause: unknown) => {
      this.breakDown(cause);
    });
    return ended;
  }

  shutdown(): void {
    if (this.phase === 'RUNNING') {
      this.phase = 'STOPPING';
      this.stop();
    }
  }

  state(): State {
    return this.phase;
  }

  /** Whether messages are being taken: connected, and not stopped by a dependency. */
  isServing(_timeoutMs: number): Promise<boolean> {
    return Promise.resolve(
      this.phase === 'RUNNING' && this.consumerTag !== undefined,
    );
  }

  recordDrain(ms: number): void {
    this.observations.recordDrain(this.source(), ms);
  }

  /**
   * The channel before the connection: a channel's close reaches the broker behind its
   * acknowledgements, and the connection's close can overtake them.
   */
  async close(): Promise<void> {
    clearTimeout(this.recheck);
    // A channel that is gone, or was closed to give its messages back, needs no close.
    await this.channel?.close().catch(() => undefined);
    await this.link?.close();
  }

  /** Each connection gets its own channel, and takes messages if the source does. */
  private async setUp(connection: BrokerConnection): Promise<void> {
    const channel = await connection.createChannel();
    channel.on('error', () => {
      this.fail();
    });
    // A connection lost during its set-up is told by no `disconnect`, only by the channel.
    channel.on('close', () => {
      if (this.channel === channel) {
        this.channel = undefined;
        this.consumerTag = undefined;
      }
    });
    await channel.prefetch(this.settings.prefetch);
    this.channel = channel;
    this.consumerTag = undefined;
    await this.consume();
  }

  private async consume(): Promise<void> {
    const channel = this.channel;
    if (channel === undefined || !this.isTaking()) {
      return;
    }
    try {
      const { consumerTag } = await channel.consume(
        this.settings.queue,
        (message) => {
          this.receive(channel, message);
        },
        { noAck: false },
      );
      this.consumerTag = consumerTag;
    } catch {
      // A lost connection sets the next one up; a refusal of the broker on this one is final.
      if (this.channel === channel) {
        this.fail();
      }
      return;
    }
    if (!this.isTaking()) {
      await this.cancelConsumer();
    }
  }

  private isTaking(): boolean {
    return this.phase === 'RUNNING' && this.paused === undefined;
  }

  private receive(channel: QueueChannel, message: QueueMessage | null): void {
    if (message === null) {
      this.fail();
      return;
    }
    // One that follows a stop stays unanswered: the broker offers it again.
    if (this.phase !== 'RUNNING') {
      return;
    }
    const delivery: Promise<void> = this.deliver(channel, message)
      .catch((cause: unknown) => {
        this.breakDown(cause);
      })
      .finally(() => this.inHand.delete(delivery));
    this.inHand.add(delivery);
  }

  /** Does the work of one message and settles it, unless the drain gave it up. */
  private async deliver(
    channel: QueueChannel,
    message: QueueMessage,
  ): Promise<void> {
    const workload = this.opened();
    const unitId = workload.findUnitId(message.content);
    if (unitId === undefined) {
      this.observations.countUnrunnable(this.source(), workload.unitKind, 1);
      workload.report('rabbitmq message rejected');
      this.answer(() => {
        channel.reject(message, false);
      });
      return;
    }
    try {
      await this.observeUnit(unitId, message);
      this.answer(() => {
        channel.ack(message);
      });
    } catch {
      if (this.abandoned.signal.aborted) {
        return;
      }
      await this.pauseWithoutDependencies();
      this.answer(() => {
        channel.reject(message, true);
      });
    }
  }

  private async observeUnit(
    unitId: string,
    message: QueueMessage,
  ): Promise<void> {
    const workload = this.opened();
    const identity = toMessageUnitIdentity(
      this.source(),
      { kind: workload.unitKind, id: unitId },
      message,
    );
    await this.observations.observe({
      identity,
      parent: readMessageContext(message),
      run: () => this.untilAbandoned(workload.settle(unitId)),
      classify: () =>
        decideFailedDelivery(identity.attempt, this.abandoned.signal.aborted),
    });
  }

  private async untilAbandoned(work: Promise<void>): Promise<void> {
    const { signal } = this.abandoned;
    let giveUp = (): void => undefined;
    const given = new Promise<never>((_, reject) => {
      giveUp = () => {
        reject(new Error('The drain deadline passed'));
      };
    });
    signal.addEventListener('abort', giveUp);
    try {
      await Promise.race([work, given]);
    } finally {
      signal.removeEventListener('abort', giveUp);
    }
  }

  /** A channel that is gone takes no answer: the broker offers its messages again. */
  private answer(settle: () => void): void {
    try {
      settle();
    } catch {
      // Nothing to do: the message is offered again.
    }
  }

  /**
   * Stops the intake if a dependency cannot be reached, so that the message about to be returned
   * does not come back at once and use up its deliveries.
   */
  private async pauseWithoutDependencies(): Promise<void> {
    if (await this.hasDependencies()) {
      return;
    }
    if (this.paused === undefined && this.phase === 'RUNNING') {
      this.opened().report('rabbitmq intake paused');
      this.paused = this.cancelConsumer();
      this.scheduleRecheck();
    }
    await this.paused;
  }

  private async hasDependencies(): Promise<boolean> {
    try {
      await this.opened().checkDependencies();
      return true;
    } catch {
      return false;
    }
  }

  private scheduleRecheck(): void {
    this.recheck = setTimeout(() => {
      this.resume().catch((cause: unknown) => {
        this.breakDown(cause);
      });
    }, DEPENDENCY_RECHECK_MS);
  }

  private async resume(): Promise<void> {
    const isBack = await this.hasDependencies();
    if (this.phase !== 'RUNNING') {
      return;
    }
    if (!isBack) {
      this.scheduleRecheck();
      return;
    }
    this.paused = undefined;
    this.opened().report('rabbitmq intake resumed');
    await this.consume();
  }

  private async cancelConsumer(): Promise<void> {
    const { channel, consumerTag } = this;
    this.consumerTag = undefined;
    if (channel !== undefined && consumerTag !== undefined) {
      // A channel that is gone has no consumer left to cancel.
      await channel.cancel(consumerTag).catch(() => undefined);
    }
  }

  private fail(): void {
    if (this.phase === 'RUNNING') {
      this.failure ??= new Error('The broker ended the consumer');
      this.phase = 'FAILED';
      this.stop();
    }
  }

  /** A step of the source's own rejected: a fault, kept also while the source is stopping. */
  private breakDown(cause: unknown): void {
    this.failure ??= new Error('A message could not be handled', { cause });
    this.fail();
  }

  private stop(): void {
    this.finish().catch((cause: unknown) => {
      this.phase = 'FAILED';
      this.end(new Error('The source could not be stopped', { cause }));
    });
  }

  /** Takes nothing new, waits for the messages in hand, and ends `takeUnits`. */
  private async finish(): Promise<void> {
    clearTimeout(this.recheck);
    const isDrained = await this.drain();
    if (!isDrained) {
      this.abandoned.abort();
      // Unacknowledged messages are offered again once their channel is closed.
      await this.channel?.close().catch(() => undefined);
      this.failure ??= new Error('The messages in hand did not settle in time');
    }
    const error = this.failure;
    this.phase = error === undefined ? 'STOPPED' : 'FAILED';
    this.end(error);
  }

  /**
   * Cancels the consumer and waits for the messages in hand. Whether both were done within the
   * deadline and the cancellation time.
   */
  private async drain(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<false>((resolve) => {
      timer = setTimeout(
        resolve,
        this.settings.drainMs + this.settings.cancelMs,
        false,
      );
    });
    const done = this.cancelConsumer()
      .then(() => Promise.allSettled(this.inHand))
      .then(() => true);
    try {
      return await Promise.race([done, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  private watchConnection(link: BrokerLink): void {
    link.on('disconnect', () => {
      this.channel = undefined;
      this.consumerTag = undefined;
      this.opened().report('rabbitmq connection lost');
    });
    link.on('connect', () => {
      this.opened().report('rabbitmq connection restored');
    });
    // Without a listener, the library ends the process; the loss is reported above.
    link.on('error', () => undefined);
    link.on('reconnect-failed', () => {
      this.fail();
    });
  }

  private watchSource(): void {
    this.observations.watchSource({
      ...this.source(),
      limit: this.settings.prefetch,
      state: () => this.state(),
      connected: () => this.isServing(0),
    });
  }

  private source(): SourceIdentity {
    return {
      role: this.role,
      system: 'rabbitmq',
      source: this.settings.queue,
    };
  }

  private opened(): QueueWorkload {
    if (this.workload === undefined) {
      throw new Error('The queue is not open');
    }
    return this.workload;
  }
}
