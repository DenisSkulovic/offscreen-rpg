import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// No test reaches a server: pages that report (WEB-28, WEB-51) send to a stub unless a test installs its own.
Object.defineProperty(navigator, 'sendBeacon', {
  value: () => true,
  configurable: true,
});
