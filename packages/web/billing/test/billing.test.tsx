import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { BillingView } from '@offscreen/billing/schemas';
import { BillingScreen } from '../src';

const OWNER = 'owner-tag-1';
const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const view = (patch: Partial<BillingView> = {}): BillingView => ({
  mode: 'test',
  membership: 'not_member',
  subscription: null,
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: true,
  canManage: false,
  ...patch,
});
const activeSubscription = {
  status: 'active',
  offer: 'membership-monthly',
  currentPeriodEnd: '2030-03-17T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  endedAt: null,
} as const;

const active = view({
  membership: 'member',
  subscription: activeSubscription,
  canSubscribe: false,
  canManage: true,
});

const show = (
  initial: Parameters<typeof BillingScreen>[0]['initial'],
  returned = false,
) =>
  render(
    <BillingScreen ownerTag={OWNER} initial={initial} returned={returned} />,
  );

describe('BillingScreen', () => {
  it('BLW-2 not a member: Subscribe, and the test-mode notice', () => {
    show({ status: 'ready', view: view() });
    expect(screen.getByText('You are not a member.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Manage membership' }),
    ).toBeNull();
    expect(screen.getByText(/Test mode/)).toBeInTheDocument();
  });

  it('BLW-2 member: active with its period end, and Manage membership only', () => {
    show({ status: 'ready', view: active });
    expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Subscribe' })).toBeNull();
  });

  it('BLW-2 cancelled at period end says when it ends; a failed payment needs attention', () => {
    const subscription = { ...activeSubscription, cancelAtPeriodEnd: true };
    const { unmount } = show({
      status: 'ready',
      view: { ...active, subscription },
    });
    expect(screen.getByText(/It ends on/)).toBeInTheDocument();
    unmount();
    show({
      status: 'ready',
      view: view({
        subscription: { ...subscription, status: 'past_due' },
        canSubscribe: false,
        canManage: true,
      }),
    });
    expect(screen.getByText(/needs attention/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
  });

  it('BLW-2 an ended membership offers Subscribe again', () => {
    show({
      status: 'ready',
      view: view({
        subscription: { ...activeSubscription, status: 'canceled' },
        canManage: true,
      }),
    });
    expect(screen.getByText('Your membership has ended.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Subscribe' }),
    ).toBeInTheDocument();
  });

  it('BLW-3 unavailable shows no action; an error offers to try again', () => {
    const { unmount } = show({ status: 'unavailable' });
    expect(screen.getByText(/not available/)).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toEqual([]);
    unmount();
    show({ status: 'error' });
    expect(
      screen.getByText('We could not load your membership.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });

  it('BLW-4 Subscribe sends one request with the owner tag and goes to the returned URL', async () => {
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => undefined);
    const owners: (string | null)[] = [];
    server.use(
      http.post('*/api/billing/checkout', async ({ request }) => {
        owners.push(request.headers.get('x-offscreen-owner'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        return HttpResponse.json({
          url: 'https://checkout.stripe.com/c/pay/cs_test_1',
        });
      }),
    );
    show({ status: 'ready', view: view() });
    const button = screen.getByRole('button', { name: 'Subscribe' });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    await userEvent.click(button);
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(
        'https://checkout.stripe.com/c/pay/cs_test_1',
      );
    });
    expect(owners).toEqual([OWNER]);
  });

  it('BLW-4 a refusal is shown and the page stays', async () => {
    server.use(
      http.post('*/api/billing/checkout', () =>
        HttpResponse.json(
          { status: 409, code: 'already_subscribed' },
          { status: 409 },
        ),
      ),
    );
    show({ status: 'ready', view: view() });
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a membership.',
    );
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  });

  it('BLW-5 returning from checkout confirms with the server once before showing a state', async () => {
    let calls = 0;
    let answer: () => void = () => undefined;
    server.use(
      http.post('*/api/billing/refresh', async () => {
        calls += 1;
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json(active);
      }),
    );
    show({ status: 'ready', view: view({ checkoutInProgress: true }) }, true);
    expect(screen.getByText('Confirming your membership…')).toBeInTheDocument();
    expect(screen.queryByText(/active/)).toBeNull();
    await waitFor(() => {
      expect(calls).toBe(1);
    });
    answer();
    expect(
      await screen.findByText(/Your membership is active/),
    ).toBeInTheDocument();
    expect(calls).toBe(1);
  });
});
