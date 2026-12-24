import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './server';

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  server.events.removeAllListeners();
  // The server files' specs run without a browser.
  if (typeof window !== 'undefined') {
    window.sessionStorage.clear();
  }
});
afterAll(() => {
  server.close();
});
