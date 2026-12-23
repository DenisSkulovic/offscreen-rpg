import '@testing-library/jest-dom/vitest';

// No test reaches a server: pages that report (WEB-28, WEB-51) send to a stub unless a test installs its own.
Object.defineProperty(navigator, 'sendBeacon', {
  value: () => true,
  configurable: true,
});
