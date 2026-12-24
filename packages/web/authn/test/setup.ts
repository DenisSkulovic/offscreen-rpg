import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, vi } from 'vitest';
import { server } from './server';

// Listening now, not in `beforeAll`: Better Auth keeps the `fetch` it finds when its client is
// created, which is when a spec imports it.
server.listen({ onUnhandledRequest: 'error' });
// As in development, where React runs every effect twice.
configure({ reactStrictMode: true });
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});
afterAll(() => {
  server.close();
});
