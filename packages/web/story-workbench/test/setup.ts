import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import type * as Navigation from 'next/navigation';
import { server } from './server';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof Navigation>()),
  ...(await import('./next-navigation')),
}));

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  cleanup();
  server.events.removeAllListeners();
  server.resetHandlers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  // The server files' specs run without a browser.
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
    document.body.replaceChildren();
  }
});
afterAll(() => {
  server.close();
});
