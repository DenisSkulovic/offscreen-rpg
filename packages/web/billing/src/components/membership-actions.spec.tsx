import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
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

const ended = view({
  subscription: { ...activeSubscription, status: 'canceled' },
  canManage: true,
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
    ['an ended membership', ended, ['Subscribe', 'See your invoices']],
    ['nothing allowed', view({ canSubscribe: false }), []],
  ])('BLW-12 BLW-35 %s', (_state, given, offered) => {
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

  it.each([
    ['not a member', view(), true],
    ['a checkout in progress', view({ checkoutInProgress: true }), true],
    ['an ended membership', ended, true],
    ['a member', active, false],
  ])(
    'BLW-36 what %s reads about renewal before Subscribe',
    (_state, given, told) => {
      show(given);
      const terms = screen.queryByText(
        'The membership renews monthly by itself. You can cancel it at any time on this page.',
      );
      if (!told) {
        expect(terms).not.toBeInTheDocument();
        return;
      }
      expect(
        terms?.compareDocumentPosition(
          screen.getByRole('button', { name: 'Subscribe' }),
        ),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    },
  );

  it('BLW-36 Subscribe is described by the renewal sentence', () => {
    show();
    expect(
      screen.getByRole('button', { name: 'Subscribe' }),
    ).toHaveAccessibleDescription(
      'The membership renews monthly by itself. You can cancel it at any time on this page.',
    );
  });

  it('BLW-4 BLW-19 BLW-35 the invoices open the management page, and no second request follows', async () => {
    const post = holdPost('portal', () => HttpResponse.error());
    show(ended);
    await userEvent.click(
      screen.getByRole('button', { name: 'See your invoices' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    post.release();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'the page that manages your membership did not open',
    );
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
