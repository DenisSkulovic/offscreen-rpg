import { onTestFinished, vi } from 'vitest';

/** Mocks `setTimeout`, also the one of `node:timers/promises`, until the case ends. */
export function mockTimeouts(): void {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout'],
    fakeNodeBuiltins: true,
  });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}
