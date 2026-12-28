import { LiveListener, type ListenerInput } from './live-listener.state.js';

/** The open listeners of one service in this process. */
export class LiveListeners<T> {
  readonly size: number = 0;

  open(input: ListenerInput<T>): LiveListener<T> {
    return new LiveListener(input, () => undefined);
  }

  count(_holder: string, _topic: string): number {
    return 0;
  }

  announce(_topic: string): void {
    throw new Error('not built');
  }

  announceAll(): void {
    throw new Error('not built');
  }
}
