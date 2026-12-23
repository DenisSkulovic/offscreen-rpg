import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { AccountUsage } from '@offscreen/admin/schemas';
import { problem } from '../../test/fixtures/answers';
import {
  OBSERVED,
  OWNER_TAG,
  missingAccount,
  usage,
} from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { UsageView } from './usage-view';

const view = (read: AccountUsage) => (
  <UsageView usage={read} ownerTag={OWNER_TAG} targetUserId="u1" />
);
const mode = (name: 'Scripted' | 'Live') =>
  within(
    screen.getByRole('region', {
      name:
        name === 'Scripted'
          ? 'Scripted mode (simulated amounts, not real money)'
          : 'Live mode (real provider expense)',
    }),
  );
/** The table row whose first cell is this limit. */
const limitRow = (region: ReturnType<typeof mode>, name: string) =>
  region.getByText(name).closest('tr') ?? document.body;

const scoped = {
  payer: 'account' as const,
  scope: { source: null, provider: 'openrouter', item: null },
  window: 'day' as const,
  durationMinutes: null,
  limitMicrousd: '10000000',
  version: '4',
  periodStart: '2026-01-02T00:00:00.000Z',
  periodEnd: '2026-01-03T00:00:00.000Z',
  countedMicrousd: '2500000',
  settledMicrousd: '2000000',
  heldMicrousd: '500000',
  remainingMicrousd: '7500000',
};
const oneModel = {
  ...scoped,
  payer: 'platform' as const,
  scope: { source: 'llm', provider: 'openrouter', item: 'openai/gpt-4o' },
  window: 'lifetime' as const,
  version: '1',
  periodStart: null,
  periodEnd: null,
};
const spendingEntry = (item: string) => ({
  scope: { source: 'llm', provider: 'openrouter', item },
  settledMicrousd: '1000000',
  heldMicrousd: '0',
});
const pagedMode = (provisionalMicrousd: string) => ({
  limits: [scoped, oneModel],
  provisionalMicrousd,
  spending: {
    scopes: [spendingEntry('model-page-one')],
    next: spendingEntry('model-page-one').scope,
  },
});
const paged = (): AccountUsage => ({
  ...usage(),
  modes: { scripted: pagedMode('0'), live: pagedMode('120000') },
});

const secondPage = () =>
  HttpResponse.json({
    status: 'page',
    observedAt: OBSERVED,
    scopes: [spendingEntry('model-page-two')],
    next: null,
  });
const onSpending = (answer: (after: unknown) => Response) => {
  server.use(
    http.get('*/api/admin/accounts/:userId/usage/spending', ({ request }) =>
      answer(
        JSON.parse(new URL(request.url).searchParams.get('after') ?? 'null'),
      ),
    ),
  );
};
const nextPage = () =>
  userEvent.setup().click(mode('Live').getByText('Next page'));

describe('UsageView', () => {
  it('ADW-6 shows each mode separately with its limits and settled cost', () => {
    render(view(usage()));
    const scripted = mode('Scripted');
    const live = mode('Live');
    const accountRow = within(limitRow(live, 'Account lifetime'));
    for (const cell of [
      'Account lifetime',
      'version 7',
      '$10.00',
      '$2.50',
      '$2.00',
      '$0.50',
      '$7.50',
    ]) {
      expect(accountRow.getByText(cell)).toBeInTheDocument();
    }
    expect(limitRow(scripted, 'Account lifetime')).toHaveTextContent(
      'version 3',
    );
    expect(scripted.getByText('Platform day')).toBeInTheDocument();
    expect(
      live.getByText('kind of usage language-model: settled $2.00, held $0.00'),
    ).toBeInTheDocument();
    expect(scripted.getByText(/Not a supplier invoice/)).toBeInTheDocument();
  });

  it('ADW-6 shows every active limit with scope, window, period end and amounts, and what of the spending may still change', () => {
    render(view(paged()));
    const live = mode('Live');
    const supplierRow = limitRow(live, 'Account day');
    for (const text of [/supplier openrouter/i, /2026-01-03|Jan 3, 2026/]) {
      expect(supplierRow).toHaveTextContent(text);
    }
    for (const amount of ['$10.00', '$2.50', '$2.00', '$0.50', '$7.50']) {
      expect(within(supplierRow).getByText(amount)).toBeInTheDocument();
    }
    expect(live.getByText(/openai\/gpt-4o/).closest('tr')).toHaveTextContent(
      /lifetime/i,
    );
    expect(
      live.getByText(
        '$0.12 of the spending is an estimate and may still change.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/may still change/)).toHaveLength(1);
  });

  it('ADW-6 shows the spending one page at a time, after the scope the page before named', async () => {
    let asked: unknown;
    onSpending((after) => {
      asked = after;
      return secondPage();
    });
    const shown = render(view(paged()));
    expect(mode('Live').getByText(/model-page-one/)).toBeInTheDocument();
    expect(mode('Live').queryByText(/model-page-two/)).not.toBeInTheDocument();
    await nextPage();
    expect(await screen.findByText(/model-page-two/)).toBeInTheDocument();
    expect(asked).toEqual(spendingEntry('model-page-one').scope);
    // A newer read starts again: its pages never join older ones.
    shown.rerender(
      view({ ...paged(), observedAt: '2026-01-02T00:01:00.000Z' }),
    );
    expect(screen.queryByText(/model-page-two/)).not.toBeInTheDocument();
  });

  it('ADW-9 says a next page could not be read, keeping what was read and the way to ask again', async () => {
    onSpending(() => problem(503, 'unavailable'));
    render(view(paged()));
    await nextPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The next page could not be read right now.',
    );
    expect(mode('Live').getByText(/model-page-one/)).toBeInTheDocument();
    expect(mode('Live').getByText('Next page')).toBeEnabled();
  });

  it('ADW-7 keeps negative headroom negative', () => {
    const read = usage();
    const accountLimit = read.modes.live.limits[0];
    if (accountLimit) {
      accountLimit.remainingMicrousd = '-1500000';
    }
    render(view(read));
    expect(limitRow(mode('Live'), 'Account lifetime')).toHaveTextContent(
      '-$1.50',
    );
  });

  it('ADW-8 shows a limit that is not set as not set, never as zero', () => {
    render(view(usage({ live: null })));
    const row = limitRow(mode('Live'), 'Account lifetime');
    expect(row).toHaveTextContent('Not set');
    expect(row).not.toHaveTextContent('$');
  });

  it('ADW-8 shows a mode without limits as such', () => {
    const read = usage();
    read.modes.live = {
      limits: [],
      provisionalMicrousd: '0',
      spending: { scopes: [], next: null },
    };
    render(view(read));
    const live = mode('Live');
    expect(
      live.getByText('No limits are set in this mode.'),
    ).toBeInTheDocument();
    expect(live.queryByRole('table')).not.toBeInTheDocument();
    expect(live.getByText('No spending is recorded.')).toBeInTheDocument();
  });

  it('ADW-8 shows a missing account as such, with no figure', () => {
    render(view(missingAccount()));
    expect(
      screen.getByText('This user has no Usage account.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });
});
