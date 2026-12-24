import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  CHECKOUT_URL,
  holdPost,
  PORTAL_URL,
  refusal,
} from '../../test/fixtures/api';
import { active, activeSubscription, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { BillingScreen } from './billing-screen';

const OWNER = 'owner-tag-1';

const show = (
  initial: Parameters<typeof BillingScreen>[0]['initial'],
  returned = false,
) =>
  render(
    <OwnerScope ownerTag={OWNER}>
      <BillingScreen ownerTag={OWNER} initial={initial} returned={returned} />
    </OwnerScope>,
  );

describe('BillingScreen states', () => {
  it('BLW-2 not a member: the sentence is announced, with Subscribe and the test-mode notice', () => {
    show({ status: 'ready', view: view() });
    expect(screen.getByText('You are not a member.')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Manage membership' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Test mode/)).toBeInTheDocument();
  });

  it('BLW-2 member: Manage membership only', () => {
    show({ status: 'ready', view: active });
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Subscribe' }),
    ).not.toBeInTheDocument();
  });

  it('BLW-2 a failed payment offers Manage membership', () => {
    show({
      status: 'ready',
      view: view({
        subscription: { ...activeSubscription, status: 'past_due' },
        canSubscribe: false,
        canManage: true,
      }),
    });
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
  });

  it('BLW-2 an ended membership offers Subscribe again, not Manage membership', () => {
    show({
      status: 'ready',
      view: view({
        subscription: { ...activeSubscription, status: 'canceled' },
        canManage: true,
      }),
    });
    expect(
      screen.getByRole('button', { name: 'Subscribe' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Manage membership' }),
    ).not.toBeInTheDocument();
  });

  it('BLW-2 a checkout in progress still offers Subscribe', () => {
    show({ status: 'ready', view: view({ checkoutInProgress: true }) });
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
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
});

const PAYING = view({ checkoutInProgress: true });

describe('BillingScreen journeys', () => {
  it('BLW-3 Try again loads the page again', async () => {
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => undefined);
    show({ status: 'error' });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    ['Subscribe', 'checkout', view(), CHECKOUT_URL],
    ['Manage membership', 'portal', active, PORTAL_URL],
  ] as const)(
    'BLW-4 %s sends one request with the owner tag and goes to the returned URL',
    async (name, command, initial, url) => {
      const assign = vi
        .spyOn(window.location, 'assign')
        .mockImplementation(() => undefined);
      const post = holdPost(command, () => HttpResponse.json({ url }));
      show({ status: 'ready', view: initial });
      const button = screen.getByRole('button', { name });
      await userEvent.click(button);
      expect(button).toBeDisabled();
      await userEvent.click(button);
      post.release();
      await waitFor(() => {
        expect(assign).toHaveBeenCalledWith(url);
      });
      expect(post.owners).toEqual([OWNER]);
    },
  );

  it('BLW-4 a refusal is shown and the page stays', async () => {
    server.use(
      http.post('*/api/billing/checkout', refusal(409, 'already_subscribed')),
    );
    show({ status: 'ready', view: view() });
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a membership.',
    );
    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  });

  it('BLW-5 returning from checkout confirms with the server once before showing a state', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    show({ status: 'ready', view: view({ checkoutInProgress: true }) }, true);
    expect(screen.getByText('Confirming your membership…')).toBeInTheDocument();
    expect(screen.queryByText(/active/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toEqual([]);
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    post.release();
    expect(
      await screen.findByText(/Your membership is active/),
    ).toBeInTheDocument();
    expect(post.owners).toHaveLength(1);
  });

  it('BLW-5 a return that cannot be confirmed says so and does not claim a membership', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    show({ status: 'ready', view: view({ checkoutInProgress: true }) }, true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not confirm your membership yet.',
    );
    expect(screen.queryByText(/active/)).not.toBeInTheDocument();
  });

  it('BLW-5 a member whose return cannot be confirmed still sees the membership and can manage it', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    show({ status: 'ready', view: active }, true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not confirm your membership yet.',
    );
    expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeEnabled();
  });

  it.each([
    [
      'is still a checkout in progress',
      PAYING,
      () => HttpResponse.json(PAYING),
    ],
    ['fails', PAYING, () => HttpResponse.error()],
    ['fails after the checkout ended', view(), () => HttpResponse.error()],
  ])(
    'BLW-5 a person who may have paid is not asked to subscribe when the answer %s',
    async (_name, initial, answer) => {
      server.use(http.post('*/api/billing/refresh', answer));
      show({ status: 'ready', view: initial }, true);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'We could not confirm your membership yet.',
      );
      expect(screen.queryByText(/Subscribe/)).not.toBeInTheDocument();
    },
  );

  it.each([
    ['Subscribe', 'checkout', false],
    ['the confirmation after Checkout', 'refresh', true],
  ] as const)(
    'BLW-4 BLW-5 a refused session on %s ends the scope instead of reading as a failure',
    async (_name, command, returned) => {
      server.use(
        http.post(`*/api/billing/${command}`, refusal(401, 'unauthenticated')),
      );
      show({ status: 'ready', view: view() }, returned);
      if (!returned) {
        await userEvent.click(
          screen.getByRole('button', { name: 'Subscribe' }),
        );
      }
      expect(
        await screen.findByText(/Your session needs refreshing/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/membership/i)).not.toBeInTheDocument();
    },
  );
});
