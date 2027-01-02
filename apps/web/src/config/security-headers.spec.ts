// @vitest-environment node
import { expect, test } from 'vitest';
import { SECURITY_HEADERS } from './security-headers';

test('WEB-24 WEB-26 the headers forbid sniffing, framing, other origins and the device features', () => {
  const headers = SECURITY_HEADERS.map(({ key, value }) => `${key}: ${value}`);

  expect(headers).toStrictEqual([
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'X-Frame-Options: DENY',
    'Cross-Origin-Opener-Policy: same-origin',
    'Cross-Origin-Resource-Policy: same-origin',
    "Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
  ]);
});
