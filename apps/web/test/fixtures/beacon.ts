import { expect, vi } from 'vitest';
import { z } from 'zod';

export const sendBeacon = vi.fn<(url: string, body: Blob) => boolean>(
  () => true,
);

/** A story page whose address holds an identifier and a query value, with its beacons kept. */
export function openStoryPage() {
  sendBeacon.mockClear();
  Object.defineProperty(navigator, 'sendBeacon', {
    value: sendBeacon,
    configurable: true,
  });
  window.history.replaceState(
    null,
    '',
    '/stories/4d0c3f5e-1111-4222-8333-944455556666?q=secret',
  );
}

/** The reports sent so far, each as JSON to the report endpoint. */
export async function sentReports() {
  return Promise.all(
    sendBeacon.mock.calls.map(async ([url, body]) => {
      expect(url).toBe('/browser-reports');
      expect(body.type).toBe('application/json');
      return z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(await body.text()));
    }),
  );
}
