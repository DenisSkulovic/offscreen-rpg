import { describe, expect, it } from 'vitest';
import * as api from '@offscreen/authn-web';

describe('public surface', () => {
  it("AW-5 returnDestination accepts only a plain path on Web's own origin", () => {
    expect(api.returnDestination('/stories/s1?view=journal')).toBe(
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
      expect(api.returnDestination(value)).toBeUndefined();
    }
  });

  it('AW-27 the root exports exactly the screens and the owner scope', () => {
    expect(Object.keys(api).sort()).toEqual([
      'AccountScreen',
      'OwnerScope',
      'PageIdentity',
      'SignInScreen',
      'returnDestination',
    ]);
    for (const value of Object.values(api)) {
      expect(typeof value).toBe('function');
    }
  });
});
