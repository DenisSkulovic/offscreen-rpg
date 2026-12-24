import { describe, expect, it } from 'vitest';
import { accountHref } from './account-href';

describe('accountHref', () => {
  it('ADW-3 ADW-34 names the page of the account, whatever its ID holds', () => {
    expect(accountHref('a/b c')).toBe('/control/a%2Fb%20c');
  });
});
