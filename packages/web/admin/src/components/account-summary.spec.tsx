import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { problem } from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { OWNER_TAG, summary } from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { AccountSummary } from './account-summary';

/** Shows the summary, answered as given; returns how often it was asked for. */
function show(answer: () => Response, granted = true) {
  const asked = { times: 0 };
  server.use(
    http.get('*/api/admin/accounts/:userId', () => {
      asked.times += 1;
      return answer();
    }),
  );
  renderWithClient(
    <AccountSummary ownerTag={OWNER_TAG} targetUserId="u1" granted={granted} />,
  );
  return asked;
}

describe('AccountSummary', () => {
  it('ADW-9 ADW-42 says it is loading, then shows the name and when it was created', async () => {
    show(() => HttpResponse.json(summary));
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Loading the account$/,
    );
    expect(await screen.findByText('Ada')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText(/^Name:/)).toHaveTextContent('Name: Ada');
    expect(screen.getByText(/Created/).querySelector('time')).toHaveAttribute(
      'datetime',
      summary.createdAt,
    );
  });

  it('ADW-42 asks for no summary the operator cannot be granted', () => {
    const asked = show(() => HttpResponse.json(summary), false);
    expect(
      screen.getByText('The account summary is not available.'),
    ).toBeInTheDocument();
    expect(asked.times).toBe(0);
  });

  it.each([403, 404])(
    'ADW-5 reads "not available" for a %s, without a retry',
    async (status) => {
      show(() => problem(status, 'not_available'));
      expect(
        await screen.findByText('The account summary is not available.'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('ADW-9 a failed read says so and offers a retry, which keeps the focus while it reads', async () => {
    const asked = show(() => problem(503, 'unavailable'));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The account summary could not be loaded.',
    );
    server.use(
      http.get('*/api/admin/accounts/:userId', () => {
        asked.times += 1;
        return delay('infinite');
      }),
    );
    await userEvent.setup().click(retry);
    await waitFor(() => {
      expect(asked.times).toBe(2);
    });
    expect(retry).toHaveFocus();
  });
});
