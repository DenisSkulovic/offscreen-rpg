/** An opaque "something changed" marker per story; it never carries story content. */
export const hintChannel = (storyId: string): string => `story:${storyId}:hint`;

export interface HintPublisher {
  /** Never throws: a broker failure must not touch the work that published the hint. */
  publish(storyId: string): Promise<void>;
  readonly failures: number;
}

export function createHintPublisher(redis: {
  publish(channel: string, message: string): Promise<unknown>;
}): HintPublisher {
  let failures = 0;
  return {
    async publish(storyId) {
      try {
        await redis.publish(hintChannel(storyId), '1');
      } catch {
        failures += 1;
      }
    },
    get failures() {
      return failures;
    },
  };
}
