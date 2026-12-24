import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { holdPost, refusal } from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { active, activeSubscription, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { MembershipActions } from './membership-actions';

const show = (given = view()) =>
  render(<MembershipActions ownerTag="owner-tag-1" view={given} />, {
    wrapper: scoped(new AbortController().signal),
  });

const names = () =>
  screen.queryAllByRole('button').map((button) => button.textContent);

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
  ])('BLW-2 %s', (_state, given, offered) => {
    show(given);
    expect(names()).toEqual(offered);
  });

  it('BLW-4 while the request runs it announces the wait, keeps focus and ignores a press', async () => {
    const post = holdPost('checkout', refusal(409, 'already_subscribed'));
    show();
    const button = screen.getByRole('button', { name: 'Subscribe' });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await userEvent.click(button);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Opening the payment page…',
      );
    });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(post.owners).toHaveLength(1);
    post.release();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('BLW-4 a refusal is told beside the button, which works again', async () => {
    server.use(
      http.post('*/api/billing/checkout', refusal(503, 'retry_later')),
    );
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The payment service did not answer. Try again in a moment.',
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(
      screen.getByRole('button', { name: 'Subscribe' }),
    ).not.toHaveAttribute('aria-disabled');
  });
});
