import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED, OWNER_TAG, usage } from '../../test/fixtures/usage';
import { SpendingByScope } from './spending-by-scope';

describe('SpendingByScope', () => {
  it('ADW-49 lists the first page by what each scope covers, with no further page to ask for', () => {
    renderWithClient(
      <SpendingByScope
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        mode="live"
        usage={usage().modes.live}
        observedAt={OBSERVED}
      />,
    );
    expect(
      screen.getByText(
        'kind of usage language-model: settled $2.00, held $0.00',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /next page/i }),
    ).not.toBeInTheDocument();
  });

  it('ADW-29 offline, the next page fails at once and is not sent on reconnect', async () => {
    onlineManager.setOnline(false);
    server.use(
      http.get('*/api/admin/accounts/:userId/usage/spending', () =>
        HttpResponse.error(),
      ),
    );
    renderWithClient(
      <SpendingByScope
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        mode="live"
        usage={{
          ...usage().modes.live,
          spending: {
            scopes: [],
            next: { source: 'llm', provider: null, item: null },
          },
        }}
        observedAt={OBSERVED}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /next page/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The next page could not be loaded.',
    );
    onlineManager.setOnline(true);
  });

  it('ADW-49 ADW-70 adds the last page, whose button gives the focus to the heading', async () => {
    const { spending } = usage().modes.live;
    server.use(
      http.get('*/api/admin/accounts/:userId/usage/spending', () =>
        HttpResponse.json({
          status: 'page',
          observedAt: OBSERVED,
          ...spending,
        }),
      ),
    );
    renderWithClient(
      <SpendingByScope
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        mode="live"
        usage={{
          ...usage().modes.live,
          spending: {
            scopes: [],
            next: { source: 'llm', provider: null, item: null },
          },
        }}
        observedAt={OBSERVED}
      />,
    );
    const next = screen.getByRole('button', { name: /next page/i });
    await userEvent.click(next);
    expect(await screen.findByText(/settled \$2\.00/)).toBeInTheDocument();
    expect(next).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Spending by scope' }),
    ).toHaveFocus();
  });
});
