/**
 * `message` is the published payload, or `null` after the connection came back: delivery is
 * at-most-once, so the listener re-reads its truth.
 */
export type SubscriberListener = (message: string | null) => void;

/** A pattern listener also receives the channel; both are `null` after the connection came back. */
export type PatternListener = (
  message: string | null,
  channel: string | null,
) => void;

export interface RedisSubscriber {
  connect(): Promise<void>;
  /** Resolves once the server has the subscription; returns its release. Rejects at once when not connected. */
  subscribe(
    channel: string,
    listener: SubscriberListener,
  ): Promise<() => Promise<void>>;
  /** Like `subscribe`, for every channel matching the glob `pattern`. */
  subscribePattern(
    pattern: string,
    listener: PatternListener,
  ): Promise<() => Promise<void>>;
  close(): void;
}
