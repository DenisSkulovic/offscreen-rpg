// Vitest's own hooks for `atCaseEnd` (CFG-21, CFG-22) and the real timers after each case (CFG-44),
// loaded before every test file.
import { afterAll, afterEach, beforeAll, onTestFinished, vi } from 'vitest';

let loading = true;
// This file's hook is the first of each test file, so it runs before any other.
beforeAll(() => {
  loading = false;
});

afterEach(() => {
  vi.useRealTimers();
});

Reflect.set(
  globalThis,
  Symbol.for('@offscreen/config/case-end'),
  (check: () => void) => {
    if (loading) {
      afterAll(() => {
        check();
      });
      return;
    }
    try {
      onTestFinished(() => {
        check();
      });
    } catch (cause) {
      throw new Error(
        'atCaseEnd: Vitest drops a check registered in beforeAll; register it in the case, in beforeEach or at the top of the file',
        { cause },
      );
    }
  },
);
