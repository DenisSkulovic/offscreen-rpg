import { LiveListener } from './live-listener.state.js';
import type { ListenerInput } from './live-listener.state.js';

/** The open listeners of one consumer in this process. */
export class LiveListeners<T> {
  private readonly all = new Set<LiveListener<T>>();

  get size(): number {
    return this.all.size;
  }

  /** Listens from this call on; one whose caller has already left is never listed. */
  open(input: ListenerInput<T>): LiveListener<T> {
    const opened = new LiveListener(input, (left) => this.all.delete(left));
    if (!input.signal.aborted) {
      this.all.add(opened);
    }
    return opened;
  }

  /** How many one holder has open, on one topic when it is named. */
  count(holder: string, topic?: string): number {
    return [...this.all].filter(
      (one) =>
        one.holder === holder && (topic === undefined || one.topic === topic),
    ).length;
  }

  /** Marks the listeners of the topic as changed; never throws. */
  announce(topic: string): void {
    for (const listener of this.all) {
      if (listener.topic === topic) {
        listener.deliver();
      }
    }
  }

  /**
   * After a possible gap in notices: every open listener is marked as changed, each at a random
   * moment within the time, so that they do not all ask `permit` at once. One that has ended by
   * then asks nothing.
   */
  announceAll(withinMs: number): void {
    for (const listener of this.all) {
      setTimeout(() => {
        listener.deliver();
      }, Math.random() * withinMs).unref();
    }
  }
}
