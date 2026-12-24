import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { server } from './server';

vi.mock('next/navigation', () => import('./next-navigation'));

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  server.resetHandlers();
  // The server files' specs run without a browser.
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', '/');
  }
});
afterAll(() => {
  server.close();
});
