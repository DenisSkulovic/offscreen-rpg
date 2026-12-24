// Vitest's own hooks for `atCaseEnd` (CFG-21, CFG-22), loaded before every test file.
import { afterAll, beforeAll, onTestFinished } from 'vitest';

let loading = true;
// This file's hook is the first of each test file, so it runs before any other.
beforeAll(() => {
  loading = false;
});

globalThis[Symbol.for('@offscreen/config/case-end')] = (check) => {
  if (loading) {
    afterAll(() => check());
    return;
  }
  try {
    onTestFinished(() => check());
  } catch (cause) {
    throw new Error(
      'atCaseEnd: Vitest drops a check registered in beforeAll; register it in the case, in beforeEach or at the top of the file',
      { cause },
    );
  }
};
