import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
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
  it('ADW-34 lists each account with its money, marks the operator and pages', async () => {
    const user = show((after) =>
      HttpResponse.json({
        ...(after === 'other'
          ? { accounts: [usageRow('third')], next: null }
          : {
              accounts: [usageRow('me'), usageRow('other', true)],
              next: 'other',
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
    expect(rows[0]).not.toHaveTextContent('Frozen');
    expect(rows[1]).toHaveTextContent('Frozen');
    expect(rows[1]).not.toHaveTextContent('(you)');

    await user.click(list.getByRole('button', { name: 'Next page' }));
    await list.findByRole('link', { name: 'third' });
    await user.click(list.getByRole('button', { name: 'First page' }));
    await list.findByRole('link', { name: 'me' });
  });

  it('ADW-34 says a refused list is not available', async () => {
    show(() => problem(404, 'not_available'));
    expect(
      await screen.findByText('Usage accounts are not available.'),
    ).toBeInTheDocument();
  });
});
