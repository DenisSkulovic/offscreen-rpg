import { describe, expect, it } from 'vitest';
import { returnDestination } from './return-destination';

const id = '0b9f3c1e-5a2d-4e7b-9c10-2f6a8d4b7e31';

/** The value the sign-in page reads: the query's text after the browser's one decoding. */
function fromQuery(raw: string): string | null {
  return new URLSearchParams(`returnTo=${raw}`).get('returnTo');
}

describe('returnDestination', () => {
  it("AW-5 returnDestination accepts only a plain path on Web's own origin", () => {
    expect(returnDestination('/stories/s1?view=journal')).toBe(
      '/stories/s1?view=journal',
    );
    for (const value of [
      null,
      '',
      'https://example.com/',
      '//example.com',
      '/\\example.com',
      '/a/../b',
      '/%2e%2e/b',
      '/a\u0000',
    ]) {
      expect(returnDestination(value)).toBeUndefined();
    }
  });

  it.each([
    '/home',
    '/stories',
    '/stories/new',
    `/stories/launches/${id}`,
    `/stories/${id}`,
    `/stories/${id}/history`,
    `/stories/${id}/history/12`,
  ])('AW-5 returns to the own-origin path %s', (path) => {
    expect(returnDestination(fromQuery(path))).toBe(path);
  });

  it.each([
    '//evil',
    '/\\evil',
    '%2F%2Fevil',
    '%252F%252Fevil',
    'javascript:alert(1)',
    'https://evil.example/home',
    '/home/../account',
    '/./home',
    '/a\\..\\..\\\\evil',
    '/a%5C..%5C..%5C%5Cevil',
    '/home%0A',
    '',
  ])('AW-5 drops the return value %s', (value) => {
    expect(returnDestination(fromQuery(value))).toBeUndefined();
  });

  it.each([
    '/.//other.example/x',
    '/a/..//other.example',
    '/..//other.example',
    '/%252e//other.example',
    '/a/%252E%252E//other.example',
    'http://localhost:3000//other.example',
  ])(
    'AW-5 drops %s, which would not stay on our site once resolved',
    (value) => {
      expect(returnDestination(fromQuery(value))).toBeUndefined();
    },
  );

  it('AW-5 keeps the query of an own-origin destination', () => {
    expect(returnDestination(fromQuery('/stories?page=2'))).toBe(
      '/stories?page=2',
    );
  });

  it.each(['/%E0%A4%A', `/%${'25'.repeat(8)}41`])(
    'AW-5 drops %s, which cannot be decoded or keeps changing',
    (value) => {
      expect(returnDestination(fromQuery(value))).toBeUndefined();
    },
  );

  it.each(['/%252e%252e/evil', '/%2F%2Fevil'])(
    'AW-5 drops %s, which escapes only after more decoding',
    (value) => {
      expect(returnDestination(fromQuery(value))).toBeUndefined();
    },
  );

  it.each(['/account', `/stories/${id}/archive`, '/stories/not-a-uuid'])(
    'AW-5 returns to any own-origin page such as %s',
    (path) => {
      expect(returnDestination(fromQuery(path))).toBe(path);
    },
  );
});
