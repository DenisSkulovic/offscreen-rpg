import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { server } from './server';

vi.mock('next/navigation', () => import('./next-navigation'));

// As in development, where React runs every effect twice.
configure({ reactStrictMode: true });

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  server.events.removeAllListeners();
  // The server file's spec runs without a browser.
  if (typeof window !== 'undefined') {
    window.sessionStorage.clear();
  }
});
afterAll(() => {
  server.close();
});
