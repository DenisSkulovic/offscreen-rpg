import { describe, expect, it } from 'vitest';
import * as api from '@offscreen/authn-web';

describe('public surface', () => {
  it('AW-27 the root exports exactly the screens and the owner scope', () => {
    expect(Object.keys(api).sort()).toEqual([
      'AccountScreen',
      'OwnerScope',
      'PageIdentity',
      'SignInScreen',
    ]);
    for (const value of Object.values(api)) {
      expect(typeof value).toBe('function');
    }
  });
});
