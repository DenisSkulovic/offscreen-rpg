/** Called with each message, and with `undefined` when some may have been missed (CA-13). */
export type SubscriberListener = (message: string | undefined) => void;

/** Also receives the channel of the message (CA-33). */
export type PatternListener = (
  message: string | undefined,
  channel: string | undefined,
) => void;

/** One process's own connection for subscriptions. */
export interface RedisSubscriber {
  readonly connect: () => Promise<void>;
  /** Resolves with the release of this one subscription. */
  readonly subscribe: (
    channel: string,
    listener: SubscriberListener,
  ) => Promise<() => Promise<void>>;
  /** As `subscribe`, for every channel that matches the glob `pattern`. */
  readonly subscribePattern: (
    pattern: string,
    listener: PatternListener,
  ) => Promise<() => Promise<void>>;
  readonly close: () => void;
}
