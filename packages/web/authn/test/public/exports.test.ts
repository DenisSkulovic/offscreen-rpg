import { describe, expect, it } from 'vitest';
import * as api from '@offscreen/authn-web';
import * as testing from '@offscreen/authn-web/testing';

describe('public surface', () => {
  it('AW-27 the root exports exactly the screens, the owner scope and the sign-in address', () => {
    expect(Object.keys(api).sort()).toEqual([
      'AccountScreen',
      'OwnerScope',
      'PageIdentity',
      'RestoreAccountScreen',
      'SignInScreen',
      'readSignInAddress',
      'returnDestination',
    ]);
    for (const value of Object.values(api)) {
      expect(typeof value).toBe('function');
    }
  });

  it('AW-27 the testing entry exports exactly the client of feature tests', () => {
    expect(Object.keys(testing)).toEqual(['scopedQueryClient']);
  });

  it('AW-27 leaves the owner-refusal rule to web-http and exports no copy', () => {
    expect(api).not.toHaveProperty('isOwnerRefusal');
  });
});
