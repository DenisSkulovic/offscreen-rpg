// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { resolveApiInternalUrl } from './api-internal-url';

const DEV = 'https://127.0.0.1:3101';

describe('resolveApiInternalUrl', () => {
  it('WEB-6 admits the service origin anywhere and the HTTPS loopback origin only in development', () => {
    expect(resolveApiInternalUrl('http://game-api:3001', 'production')).toBe(
      'http://game-api:3001',
    );
    expect(resolveApiInternalUrl('http://game-api:3001', 'development')).toBe(
      'http://game-api:3001',
    );
    expect(resolveApiInternalUrl(DEV, 'development')).toBe(DEV);
    expect(resolveApiInternalUrl('https://127.0.0.1:1024', 'development')).toBe(
      'https://127.0.0.1:1024',
    );
    expect(
      resolveApiInternalUrl('https://127.0.0.1:65535', 'development'),
    ).toBe('https://127.0.0.1:65535');
  });

  it.each(['production', 'test', undefined])(
    'WEB-6 refuses the loopback origin in %s',
    (env) => {
      expect(resolveApiInternalUrl(DEV, env)).toBeNull();
    },
  );

  it.each([
    undefined,
    '',
    'http://127.0.0.1:3001', // plaintext
    'http://127.0.0.1:3101',
    'https://localhost:3101',
    'https://[::1]:3101',
    'https://127.0.0.2:3101',
    'https://127.0.0.1',
    'https://127.0.0.1:1023',
    'https://127.0.0.1:65536',
    'https://127.0.0.1:99999',
    'https://127.0.0.1:03101',
    'https://127.0.0.1:310a',
    'https://127.0.0.1:3101/',
    'https://127.0.0.1:3101/api',
    'https://127.0.0.1:3101?x=1',
    'https://127.0.0.1:3101#x',
    'https://user@127.0.0.1:3101',
    ' https://127.0.0.1:3101',
    'https://127.0.0.1:3101\n',
    'https://evil.example:3101',
    'http://localhost:3001',
    'http://game-api:3002',
    'https://game-api:3001',
    'http://evil.example',
  ])('WEB-6 refuses %s', (value) => {
    expect(resolveApiInternalUrl(value, 'development')).toBeNull();
  });
});
