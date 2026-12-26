import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http } from 'msw';
import { describe, expect, it } from 'vitest';
import { refusal } from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { active, activeSubscription, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { MembershipActions } from './membership-actions';

const show = (given = view()) =>
  render(<MembershipActions ownerTag="owner-tag-1" view={given} />, {
    wrapper: scoped(new AbortController().signal),
  });

describe('MembershipActions', () => {
  it.each([
    ['not a member', view(), ['Subscribe']],
    [
      'a checkout in progress',
      view({ checkoutInProgress: true }),
      ['Subscribe'],
    ],
    ['a member', active, ['Manage membership']],
    [
      'an ended membership',
      view({
        subscription: { ...activeSubscription, status: 'canceled' },
        canManage: true,
      }),
      ['Subscribe'],
    ],
    ['nothing allowed', view({ canSubscribe: false }), []],
  ])('BLW-12 %s', (_state, given, offered) => {
    show(given);
    expect(
      screen.queryAllByRole('button').map((button) => button.textContent),
    ).toEqual(offered);
  });

  it('BLW-13 BLW-22 a refusal is told, and focus stays when Subscribe becomes Manage membership', async () => {
    server.use(
      http.post('*/api/billing/checkout', refusal(409, 'already_subscribed')),
    );
    const { rerender } = show();
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a membership.',
    );
    rerender(<MembershipActions ownerTag="owner-tag-1" view={active} />);
    expect(
      screen.getByRole('button', { name: 'Manage membership' }),
    ).toHaveFocus();
  });

  it('BLW-20 says that the payment page is being opened', async () => {
    server.use(
      http.post('*/api/billing/checkout', async () => {
        await delay('infinite');
      }),
    );
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Opening the payment page…',
    );
  });
});
