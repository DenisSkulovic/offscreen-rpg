import { describe, expect, it } from 'vitest';
import { failedSignInAddress, readSignInAddress } from './address';

describe('readSignInAddress', () => {
  it('AW-4 AW-5 without a query there is no notice, and sign-in goes home', () => {
    expect(readSignInAddress({})).toEqual({
      failed: false,
      destination: '/home',
    });
  });

  it('AW-4 only the exact error value means a failed sign-in', () => {
    expect(readSignInAddress({ error: 'signin' }).failed).toBe(true);
    expect(readSignInAddress({ error: 'other' }).failed).toBe(false);
  });

  it.each([
    ['/stories?page=2', '/stories?page=2'],
    ['//evil', '/home'],
    ['%2F%2Fevil', '/home'],
    ['', '/home'],
  ])('AW-5 the return value %s leads to %s', (returnTo, destination) => {
    expect(readSignInAddress({ returnTo }).destination).toBe(destination);
  });

  it('AW-5 a parameter given more than once counts as not given', () => {
    expect(
      readSignInAddress({
        error: ['signin', 'signin'],
        returnTo: ['/stories', '/account'],
      }),
    ).toEqual({ failed: false, destination: '/home' });
  });
});

describe('failedSignInAddress', () => {
  it('AW-4 AW-33 says that sign-in failed and keeps the destination', () => {
    const url = new URL(
      failedSignInAddress('/stories?page=2'),
      'https://web.test',
    );
    expect(url.pathname).toBe('/sign-in');
    expect(readSignInAddress(Object.fromEntries(url.searchParams))).toEqual({
      failed: true,
      destination: '/stories?page=2',
    });
  });

  it.fails(
    'AW-4 the notice shows although Better Auth adds the code of the failure',
    () => {
      const address = `${failedSignInAddress('/stories')}&error=access_denied`;
      const { searchParams } = new URL(address, 'https://web.test');
      const error = searchParams.getAll('error');
      expect(readSignInAddress({ error }).failed).toBe(true);
    },
  );
});
