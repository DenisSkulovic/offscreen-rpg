// ADW-6 specification test: every active limit with its scope, window, period end and amounts; the spending list
// one page at a time with a next-page control.
import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { AccountDetailScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const OBSERVED = '2026-01-02T00:00:00.000Z';

const amounts = {
  countedMicrousd: '2500000',
  settledMicrousd: '2000000',
  heldMicrousd: '500000',
  remainingMicrousd: '7500000',
};
const limits = [
  {
    payer: 'account',
    scope: { source: null, provider: 'openrouter', item: null },
    window: 'day',
    durationMinutes: null,
    limitMicrousd: '10000000',
    version: '4',
    periodStart: '2026-01-02T00:00:00.000Z',
    periodEnd: '2026-01-03T00:00:00.000Z',
    ...amounts,
  },
  {
    payer: 'platform',
    scope: { source: 'llm', provider: 'openrouter', item: 'openai/gpt-4o' },
    window: 'lifetime',
    durationMinutes: null,
    limitMicrousd: '10000000',
    version: '1',
    periodStart: null,
    periodEnd: null,
    ...amounts,
  },
];
const spendingEntry = (item: string) => ({
  scope: { source: 'llm', provider: 'openrouter', item },
  settledMicrousd: '1000000',
  heldMicrousd: '0',
});
const mode = (provisionalMicrousd: string) => ({
  limits,
  provisionalMicrousd,
  spending: {
    scopes: [spendingEntry('model-page-one')],
    next: { source: 'llm', provider: 'openrouter', item: 'model-page-one' },
  },
});

describe('ADW-6 the account page shows the metering figures', () => {
  it('ADW-6 shows every active limit with scope, window, period end and amounts, and spending a page at a time, with what of it may still change', async () => {
    server.use(
      http.get('*/api/admin/accounts/:userId', () =>
        HttpResponse.json({
          userId: 'u1',
          name: 'Ada',
          createdAt: OBSERVED,
          observedAt: OBSERVED,
        }),
      ),
      http.get('*/api/admin/accounts/:userId/usage', () =>
        HttpResponse.json({
          status: 'account',
          accountFreeze: null,
          platformFreeze: null,
          accountId: '00000000-0000-4000-8000-000000000001',
          observedAt: OBSERVED,
          modes: { scripted: mode('0'), live: mode('120000') },
        }),
      ),
      http.get('*/api/admin/accounts/:userId/usage/spending', ({ request }) => {
        const after = new URL(request.url).searchParams.get('after');
        expect(JSON.parse(after ?? 'null')).toEqual({
          source: 'llm',
          provider: 'openrouter',
          item: 'model-page-one',
        });
        return HttpResponse.json({
          status: 'page',
          observedAt: OBSERVED,
          scopes: [spendingEntry('model-page-two')],
          next: null,
        });
      }),
    );
    render(
      <OwnerScope ownerTag={OWNER_TAG}>
        <AccountDetailScreen
          ownerTag={OWNER_TAG}
          targetUserId="u1"
          canSetAllowance
          canReadSummary
        />
      </OwnerScope>,
    );

    const live = await screen.findByRole('region', {
      name: 'Live mode (real provider expense)',
    });
    const supplierRow = await within(live).findByRole('row', {
      name: /day.*openrouter/i,
    });
    for (const text of [
      /supplier openrouter/i,
      /day/i,
      /2026-01-03|Jan 3, 2026/,
    ]) {
      expect(supplierRow).toHaveTextContent(text);
    }
    for (const amount of ['$10.00', '$2.50', '$2.00', '$0.50', '$7.50']) {
      expect(within(supplierRow).getByText(amount)).toBeInTheDocument();
    }
    const itemRow = within(live).getByRole('row', {
      name: /openai\/gpt-4o/,
    });
    expect(itemRow).toHaveTextContent(/lifetime/i);

    expect(
      within(live).getByText(
        '$0.12 of the spending is an estimate and may still change.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/may still change/)).toHaveLength(1);

    expect(within(live).getByText(/model-page-one/)).toBeInTheDocument();
    expect(within(live).queryByText(/model-page-two/)).not.toBeInTheDocument();
    await userEvent.click(
      within(live).getByRole('button', { name: /next page/i }),
    );
    expect(await within(live).findByText(/model-page-two/)).toBeInTheDocument();
  });
});
