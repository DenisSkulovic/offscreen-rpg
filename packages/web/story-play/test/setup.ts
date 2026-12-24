import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './server';

// As in development, where React runs every effect twice.
configure({ reactStrictMode: true });

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  // The server file's spec runs without a browser.
  if (typeof window !== 'undefined') {
    window.sessionStorage.clear();
  }
});
afterAll(() => {
  server.close();
});
