import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminAnswers,
  ownerTag,
  refused,
} from '../../../../test/fixtures/admin-api';
import ControlAccountPage from './page';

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

const account = (userId: string) =>
  ControlAccountPage({
    params: Promise.resolve({ userId }),
    searchParams: Promise.resolve({}),
  });
const render = () => account('u2');

describe('Control account page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['u1', true],
    ['u2', false],
  ])(
    'ADW-42 the summary of %s is asked for only when it is the operator’s own account',
    async (userId, canReadSummary) => {
      adminAnswers(200, {
        environment: 'offscreen-0123456789abcdef',
        actions: ['control.enter', 'account.summary.read'],
      });
      const page = await account(userId);
      expect(page.props).toMatchObject({
        children: { props: { targetUserId: userId, canReadSummary } },
      });
    },
  );

  it.each([
    [['control.enter'], false],
    [['control.enter', 'account.allowance.set'], true],
  ])(
    'WEB-14 WEB-16 with the grants %j the account belongs to this session and offers the allowance: %s',
    async (actions, canSetAllowance) => {
      adminAnswers(200, { environment: 'offscreen-0123456789abcdef', actions });
      // The operator's own account: without the grant even its summary is not asked for.
      expect((await account('u1')).props).toMatchObject({
        ownerTag,
        children: {
          key: 'u1',
          props: { ownerTag, canSetAllowance, canReadSummary: false },
        },
      });
    },
  );

  // Next hands a segment to the page encoded, whatever the address was typed as.
  it.each([
    ['player%20one', 'player one'],
    ['ada%40example.test', 'ada@example.test'],
    ['%D0%96%2F100%25', 'Ж/100%'],
  ])('ADW-87 the segment %s is the account %j', async (segment, userId) => {
    adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    expect((await account(segment)).props).toMatchObject({
      children: { key: userId, props: { targetUserId: userId } },
    });
  });

  it.each([
    [403, 'forbidden'],
    // A release host has no Admin routes.
    [404, 'not_available'],
  ])('WEB-17 is not found when the API answers %i', async (status, code) => {
    const requested = refused(status, code);
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
  });

  it('WEB-18 shows only the unavailable state when admission cannot be checked', async () => {
    refused(503, 'unavailable');
    const element = await render();
    const type: unknown = element.type;
    expect(typeof type === 'function' ? type.name : undefined).toBe(
      'ControlUnavailable',
    );
    expect(element.props).toEqual({});
  });

  it('WEB-16 renders once the API admits the session, checked by this route itself', async () => {
    const requested = adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    await expect(render()).resolves.toBeDefined();
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
  });
});
