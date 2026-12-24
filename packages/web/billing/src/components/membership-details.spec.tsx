import type { BillingView } from '@offscreen/billing/schemas';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { holdPost } from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { active, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { MembershipDetails } from './membership-details';

const PAYING = view({ checkoutInProgress: true });
const UNCONFIRMED = 'We could not confirm your membership yet.';

const show = (given: BillingView, returned: boolean) =>
  render(
    <MembershipDetails
      ownerTag="owner-tag-1"
      view={given}
      returned={returned}
    />,
    { wrapper: scoped(new AbortController().signal) },
  );

describe('MembershipDetails', () => {
  it('BLW-2 shows the test-mode notice, the state and the action', () => {
    show(view(), false);
    expect(screen.getByText(/Test mode/)).toBeInTheDocument();
    expect(screen.getByText('You are not a member.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Subscribe' }),
    ).toBeInTheDocument();
  });

  it('BLW-5 after a return it announces the confirmation in place of a state', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(PAYING));
    show(PAYING, true);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Confirming your membership…',
    );
    expect(screen.queryAllByRole('button')).toEqual([]);
    post.release();
    expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
  });

  it('BLW-5 an unanswered confirmation offers no Subscribe to a person who may have paid', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    show(view(), true);
    expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
    expect(screen.queryByText('You are not a member.')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('BLW-5 an unanswered confirmation leaves a member the membership as last known', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    show(active, true);
    expect(await screen.findByRole('alert')).toHaveTextContent(UNCONFIRMED);
    expect(screen.getByText(/Your membership is active/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toBeInTheDocument();
  });
});
