import { onTestFinished, vi } from 'vitest';

/**
 * Makes one operation of the tab's storage throw until the case ends. happy-dom's storage is a
 * proxy that Vitest's own restoring does not reach, so it is restored here.
 */
export function breakStorage(method: 'getItem' | 'setItem' | 'removeItem') {
  const spy = vi.spyOn(window.sessionStorage, method).mockImplementation(() => {
    throw new Error('refused');
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
}
