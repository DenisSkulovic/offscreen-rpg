import type { BillingView } from '@offscreen/billing/schemas';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { holdPost } from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { active, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { MembershipDetails } from './membership-details';

const PAYING = view({ checkoutInProgress: true });
const UNCONFIRMED = 'We could not confirm your membership yet.';

const Scope = scoped(new AbortController().signal);

const returnedTo = (given: BillingView) => (
  <Scope>
    <MembershipDetails ownerTag="owner-tag-1" view={given} returned />
  </Scope>
);

describe('MembershipDetails', () => {
  it('BLW-5 BLW-28 the page starts with an empty status and no state, and then says that it confirms', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(PAYING));
    const page = document.createElement('div');
    page.innerHTML = renderToString(returnedTo(PAYING));
    expect(page.querySelector('[role=status]')).toBeEmptyDOMElement();
    expect(page.querySelector('button')).toBeNull();

    render(returnedTo(PAYING));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Confirming your membership…$/,
      );
    });
    expect(screen.queryAllByRole('button')).toEqual([]);
    post.release();
    expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
  });

  it.each([
    [
      'is still a checkout in progress',
      PAYING,
      () => HttpResponse.json(PAYING),
    ],
    [
      'does not come, though the checkout ended',
      view(),
      () => HttpResponse.error(),
    ],
    [
      'says that the payment service did not confirm it',
      view(),
      () => HttpResponse.json(view({ unconfirmed: true })),
    ],
  ])(
    'BLW-29 a person who may have paid is told no state and offered no Subscribe when the answer %s',
    async (_name, given, answer) => {
      server.use(http.post('*/api/billing/refresh', answer));
      render(returnedTo(given));
      expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.queryAllByRole('button')).toEqual([]);
    },
  );

  it.each([
    ['does not come', () => HttpResponse.error()],
    [
      'says that the payment service did not confirm it',
      () => HttpResponse.json({ ...active, unconfirmed: true }),
    ],
  ])(
    'BLW-29 BLW-30 a member keeps the membership as last known when the answer %s',
    async (_name, answer) => {
      server.use(http.post('*/api/billing/refresh', answer));
      render(returnedTo(active));
      expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
      expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Manage membership' }),
      ).toBeInTheDocument();
    },
  );
});
