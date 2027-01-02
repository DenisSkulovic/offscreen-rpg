/** One listener over fake time, whose checks a case answers one by one. */
import { vi } from 'vitest';
import type {
  ListenerInput,
  LiveListener,
} from '../../src/listeners/live-listener.state.js';

export const TICK_MS = 60_000;
export const PAUSE_MS = 1000;

export async function turn(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

export function listenerSetup(
  Listener: typeof LiveListener,
  given: Partial<ListenerInput<string>>,
) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const checks: {
    resolve: (allowed: boolean) => void;
    reject: (cause: Error) => void;
  }[] = [];
  const closed: LiveListener<string>[] = [];
  const liveListener = new Listener<string>(
    {
      topic: 's',
      holder: 'u',
      notice: 'told',
      quiet: 'quiet',
      signal: new AbortController().signal,
      tickMs: TICK_MS,
      pauseMs: PAUSE_MS,
      permit: () =>
        new Promise((resolve, reject) => checks.push({ resolve, reject })),
      ...given,
    },
    (one) => closed.push(one),
  );
  /** Takes the next value, and what has arrived of it so far. */
  const take = () => {
    const taken: { with?: IteratorResult<string, string> } = {};
    const next = liveListener.next().then((result) => (taken.with = result));
    return { taken, next };
  };
  const answer = async (allowed = true) => {
    checks.shift()?.resolve(allowed);
    await turn();
  };
  /** The check gets no answer. */
  const fail = async () => {
    checks.shift()?.reject(new Error('unreadable'));
    await turn();
  };
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const tick = () => pass(TICK_MS);
  /** The check answers no. */
  const refuse = () => answer(false);
  /** A change, read and told. */
  const tellOne = async () => {
    const first = take();
    liveListener.deliver();
    await turn();
    await answer();
    await first.next;
  };
  /** A change whose check gets no answer; the reader goes on waiting. */
  const failOne = async () => {
    const first = take();
    liveListener.deliver();
    await turn();
    await fail();
    return first;
  };
  return {
    liveListener,
    checks,
    closed,
    take,
    answer,
    fail,
    refuse,
    failOne,
    pass,
    tick,
    tellOne,
  };
}

/** Whatever ends a listener, and the reason it then gives. */
export interface Ending {
  readonly how: string;
  readonly end: (one: LiveListener<string>, abort: AbortController) => unknown;
  readonly permit?: () => Promise<boolean>;
  readonly why: 'left' | 'refused' | 'unanswered';
}

export function deliver(one: LiveListener<string>): void {
  one.deliver();
}
