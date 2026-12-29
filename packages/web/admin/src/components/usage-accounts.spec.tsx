import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { problem } from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED, OWNER_TAG, usageRow } from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { UsageAccounts } from './usage-accounts';

function show(answer: (after: string | null) => Response) {
  server.use(
    http.get('*/api/admin/usage-accounts', ({ request }) =>
      answer(new URL(request.url).searchParams.get('cursor')),
    ),
  );
  renderWithClient(<UsageAccounts ownerTag={OWNER_TAG} userId="me" />);
  return userEvent.setup();
}

describe('UsageAccounts', () => {
  it('ADW-8 ADW-34 ADW-40 ADW-43 ADW-47 ADW-83 ADW-88 lists each account with its money, marks the operator and pages', async () => {
    const position = { spentTodayMicrousd: '0', userId: 'other' };
    const user = show((after) =>
      HttpResponse.json({
        ...(after === JSON.stringify(position)
          ? { accounts: [usageRow('third')], next: null }
          : {
              accounts: [
                { ...usageRow('me'), spentTodayMicrousd: '1250000000' },
                usageRow('other', true),
              ],
              next: position,
            }),
        observedAt: OBSERVED,
      }),
    );
    const list = within(screen.getByRole('region', { name: 'Usage accounts' }));
    expect(await list.findByRole('link', { name: 'me' })).toHaveAttribute(
      'href',
      '/control/me',
    );
    const rows = list.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('(you)');
    expect(rows[0]).toHaveTextContent(
      'Scripted: allowance not set, spent $0.00',
    );
    expect(rows[0]).toHaveTextContent('Live: allowance $10.00, spent $2.50');
    // Once in each row: only the live spending holds an estimate.
    expect(list.getAllByText(/may still change/)).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(
      'spent $2.50. $0.12 of it is an estimate and may still change.',
    );
    expect(rows[0]).toHaveTextContent(
      'Live, spent or reserved today (UTC): $1,250.00',
    );
    expect(rows[1]).toHaveTextContent(
      'Live, spent or reserved today (UTC): $0.00',
    );
    expect(
      list.getByText(
        'Sorted by what was spent or reserved today (UTC), highest first.',
      ),
    ).toBeInTheDocument();
    expect(rows[0]).not.toHaveTextContent('Frozen');
    expect(rows[1]).toHaveTextContent('Frozen');
    expect(rows[1]).not.toHaveTextContent('(you)');

    await user.click(list.getByRole('button', { name: 'Next page' }));
    await list.findByRole('link', { name: 'third' });
    await user.click(list.getByRole('button', { name: 'First page' }));
    await list.findByRole('link', { name: 'me' });
    const first = list.getByRole('button', { name: 'First page' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-disabled', 'true');
  });

  it('ADW-43 ADW-70 keeps the page, dimmed, and the focus of its button while the next one is read', async () => {
    const answer = Promise.withResolvers<null>();
    server.use(
      http.get('*/api/admin/usage-accounts', async ({ request }) => {
        const isNext = new URL(request.url).searchParams.has('cursor');
        if (isNext) {
          await answer.promise;
        }
        return HttpResponse.json({
          accounts: [usageRow(isNext ? 'second' : 'first')],
          next: isNext ? null : { spentTodayMicrousd: '0', userId: 'first' },
          observedAt: OBSERVED,
        });
      }),
    );
    renderWithClient(<UsageAccounts ownerTag={OWNER_TAG} userId="me" />);
    const user = userEvent.setup();
    await screen.findByRole('link', { name: 'first' });
    const next = screen.getByRole('button', { name: 'Next page' });
    await user.click(next);
    expect(screen.getByRole('link', { name: 'first' })).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'true');
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    answer.resolve(null);
    expect(await screen.findByRole('link', { name: 'second' })).toBeVisible();
    expect(screen.getByRole('list')).not.toHaveAttribute('aria-busy', 'true');
    // The last page leads nowhere, and its button still holds the focus.
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
  });

  it('ADW-82 says politely that the next page is being read', async () => {
    const user = show(() =>
      HttpResponse.json({
        accounts: [usageRow('first')],
        next: { spentTodayMicrousd: '0', userId: 'first' },
        observedAt: OBSERVED,
      }),
    );
    await screen.findByRole('link', { name: 'first' });
    server.use(http.get('*/api/admin/usage-accounts', () => delay('infinite')));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('status')).toHaveTextContent(/loading|reading/i);
  });

  it('ADW-5 the page before is gone once the next is refused', async () => {
    const user = show((after) =>
      after === null
        ? HttpResponse.json({
            accounts: [usageRow('first')],
            next: { spentTodayMicrousd: '0', userId: 'first' },
            observedAt: OBSERVED,
          })
        : problem(403, 'forbidden'),
    );
    await screen.findByRole('link', { name: 'first' });
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(
      await screen.findByText('Usage accounts are not available.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'first' }),
    ).not.toBeInTheDocument();
  });

  it('ADW-70 Try again on a further page that failed keeps the focus while it is read', async () => {
    const user = show((after) =>
      after === null
        ? HttpResponse.json({
            accounts: [usageRow('first')],
            next: { spentTodayMicrousd: '0', userId: 'first' },
            observedAt: OBSERVED,
          })
        : problem(503, 'unavailable'),
    );
    await screen.findByRole('link', { name: 'first' });
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    const again = await screen.findByRole('button', { name: 'Try again' });
    server.use(http.get('*/api/admin/usage-accounts', () => delay('infinite')));
    await user.click(again);
    await waitFor(() => {
      expect(again).toHaveAttribute('aria-disabled', 'true');
    });
    expect(again).toHaveFocus();
  });

  it('ADW-9 offers to ask again for a list that could not be loaded', async () => {
    show(() => problem(503, 'unavailable'));
    expect(
      await screen.findByText('The Usage accounts could not be loaded.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });

  it('ADW-5 says a refused list is not available', async () => {
    show(() => problem(404, 'not_available'));
    expect(
      await screen.findByText('Usage accounts are not available.'),
    ).toBeInTheDocument();
  });
});
