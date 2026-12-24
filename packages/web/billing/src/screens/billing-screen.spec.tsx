import { OwnerScope } from '@offscreen/authn-web';
import type { BillingView } from '@offscreen/billing/schemas';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient,
} from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  CHECKOUT_URL,
  holdPost,
  holdRead,
  PORTAL_URL,
  refusal,
} from '../../test/fixtures/api';
import { active, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { billingOptions } from '../queries';
import { BillingScreen } from './billing-screen';

const OWNER = 'owner-tag-1';

/** The page as the route mounts it: with the view the server read, or without when that read failed. */
function show(read?: BillingView, returned = false) {
  const client = new QueryClient();
  if (read) {
    client.setQueryData(billingOptions(OWNER).queryKey, read);
  }
  return render(
    <OwnerScope ownerTag={OWNER}>
      <HydrationBoundary state={dehydrate(client)}>
        <BillingScreen ownerTag={OWNER} returned={returned} />
      </HydrationBoundary>
    </OwnerScope>,
  );
}

const headings = () =>
  screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent);

describe('BillingScreen states', () => {
  it('BLW-1 BLW-2 shows what the server read, without reading again', () => {
    const sent = vi.spyOn(window, 'fetch');
    show(active);
    expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();
    expect(headings()).toEqual(['Membership']);
  });

  it('BLW-1 BLW-3 says that it loads, and reads for itself what the server could not', async () => {
    const read = holdRead(() => HttpResponse.json(view()));
    show();
    expect(screen.getByText('Loading your membership')).toBeInTheDocument();
    expect(headings()).toEqual(['Membership']);
    read.release();
    expect(
      await screen.findByText('You are not a member.'),
    ).toBeInTheDocument();
  });

  it('BLW-3 billing that is not configured shows no action', async () => {
    server.use(http.get('*/api/billing', refusal(404, 'not_available')));
    show();
    expect(await screen.findByText(/not available/)).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(headings()).toEqual(['Membership']);
  });

  it('BLW-3 Try again reads a membership that could not be loaded', async () => {
    server.use(http.get('*/api/billing', refusal(403, 'forbidden')));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The membership could not be loaded.',
    );
    expect(headings()).toEqual(['Membership']);
    server.use(http.get('*/api/billing', () => HttpResponse.json(view())));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('You are not a member.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('BLW-3 a later read that fails keeps the membership and says so', async () => {
    server.use(
      http.get('*/api/billing', refusal(403, 'forbidden')),
      http.post('*/api/billing/portal', refusal(409, 'no_customer')),
    );
    show(active);
    // A failed command reads the membership again.
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage membership' }),
    );
    expect(
      await screen.findByText('The membership could not be refreshed.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
  });
});

const PAYING = view({ checkoutInProgress: true });

describe('BillingScreen journeys', () => {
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
      show(initial);
      const button = screen.getByRole('button', { name });
      await userEvent.click(button);
      expect(button).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(button);
      post.release();
      await waitFor(() => {
        expect(assign).toHaveBeenCalledWith(url);
      });
      expect(post.owners).toEqual([OWNER]);
    },
  );

  it('BLW-4 a refusal is shown, the page stays and shows the membership as it is now', async () => {
    server.use(
      http.post('*/api/billing/checkout', refusal(409, 'already_subscribed')),
      http.get('*/api/billing', () => HttpResponse.json(active)),
    );
    show(view());
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a membership.',
    );
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeEnabled();
  });

  it('BLW-5 returning from checkout confirms with the server once before showing a state', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    show(PAYING, true);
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
    show(PAYING, true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not confirm your membership yet.',
    );
    expect(screen.queryByText(/active/)).not.toBeInTheDocument();
  });

  it('BLW-5 a member whose return cannot be confirmed still sees the membership and can manage it', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    show(active, true);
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
      show(initial, true);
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
      show(view(), returned);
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
