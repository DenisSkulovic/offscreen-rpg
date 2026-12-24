import { describe, expect, it } from 'vitest';
import { accountHref, readFilter, withFilter } from './address';

describe('the addresses of Control', () => {
  it('ADW-3 ADW-34 names the page of the account, whatever its ID holds', () => {
    expect(accountHref('a/b c')).toBe('/control/a%2Fb%20c');
  });

  it('ADW-3 reads back the filter it wrote, and leaves no empty one behind', () => {
    const page = 'http://localhost/control';
    const filtered = withFilter(page, 'a&b c');
    expect(readFilter(new URL(filtered).searchParams)).toBe('a&b c');
    expect(withFilter(filtered, '')).toBe(page);
    expect(readFilter(new URL(page).searchParams)).toBe('');
  });
});
