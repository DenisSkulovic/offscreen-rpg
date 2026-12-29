import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountTag,
  adminAnswers,
  ownerTag,
  refused,
} from '../../test/fixtures/admin-api';
import { requireOperator } from './operator-entry';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=1' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

describe('the operator a Control page is for', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-17 is not found when the API refuses admission', async () => {
    refused(403, 'forbidden');
    await expect(requireOperator()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('WEB-18 is nobody when admission cannot be checked', async () => {
    refused(503, 'unavailable');
    await expect(requireOperator()).resolves.toBeUndefined();
  });

  it('WEB-16 is the session and what the API says of it once admitted', async () => {
    adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    await expect(requireOperator()).resolves.toMatchObject({
      id: 'u1',
      ownerTag,
      accountTag,
      me: { actions: ['control.enter'] },
    });
  });
});
