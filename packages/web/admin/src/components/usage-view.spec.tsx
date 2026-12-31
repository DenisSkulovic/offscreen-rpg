import { OwnerScope } from '@offscreen/authn-web';
import { screen, within } from '@testing-library/react';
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
import { renderWithClient as render } from '../../test/fixtures/render';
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
/** The table row of a limit, by its accessible name. */
const limitRow = (region: ReturnType<typeof mode>, name: RegExp) =>
  region.getByRole('row', { name });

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
/** Answers each read of a further page, and keeps what each one asked for. */
const onSpending = (answer: () => Response | Promise<Response>) => {
  const asked: { mode: string | null; after: unknown }[] = [];
  server.use(
    http.get('*/api/admin/accounts/:userId/usage/spending', ({ request }) => {
      const query = new URL(request.url).searchParams;
      asked.push({
        mode: query.get('mode'),
        after: JSON.parse(query.get('cursor') ?? 'null'),
      });
      return answer();
    }),
  );
  return asked;
};
const nextPage = () =>
  userEvent
    .setup()
    .click(mode('Live').getByRole('button', { name: /next page/i }));

describe('UsageView', () => {
  it('ADW-6 ADW-49 shows each mode separately with its limits and settled cost', () => {
    render(view(usage()));
    const scripted = mode('Scripted');
    const live = mode('Live');
    const accountRow = within(limitRow(live, /^Account lifetime/));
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
    expect(limitRow(scripted, /^Account lifetime/)).toHaveTextContent(
      'version 3',
    );
    expect(limitRow(scripted, /^Platform day/)).toBeInTheDocument();
    expect(
      live.getByText('kind of usage language-model: settled $2.00, held $0.00'),
    ).toBeInTheDocument();
    expect(scripted.getByText(/Not a supplier invoice/)).toBeInTheDocument();
  });

  it('ADW-83 sets the amounts of the limits in right-aligned columns of equal digits', () => {
    render(view(usage()));
    const table = mode('Live').getByRole('table', { name: 'Live limits' });
    const headers = ['Amount', 'Counted', 'Settled', 'Held', 'Remaining'].map(
      (name) => within(table).getByRole('columnheader', { name }),
    );
    const row = within(limitRow(mode('Live'), /^Account lifetime/));
    const cells = ['$10.00', '$2.50', '$2.00', '$0.50', '$7.50'].map((amount) =>
      row.getByRole('cell', { name: amount }),
    );
    for (const element of [...headers, ...cells]) {
      expect(element).toHaveClass('text-right', 'tabular-nums');
    }
  });

  it('ADW-27 names the limits of each mode', () => {
    render(view(usage()));
    for (const name of ['Scripted', 'Live'] as const) {
      expect(
        mode(name).getByRole('table', { name: `${name} limits` }),
      ).toBeVisible();
    }
  });

  it('ADW-7 ADW-47 ADW-48 shows every active limit with scope, window, period end and amounts, and what of the spending may still change', () => {
    render(view(paged()));
    const live = mode('Live');
    const supplierRow = limitRow(live, /day.*openrouter/i);
    for (const text of [/supplier openrouter/i, /2026-01-03|Jan 3, 2026/]) {
      expect(supplierRow).toHaveTextContent(text);
    }
    for (const amount of ['$10.00', '$2.50', '$2.00', '$0.50', '$7.50']) {
      expect(within(supplierRow).getByText(amount)).toBeInTheDocument();
    }
    expect(limitRow(live, /openai\/gpt-4o/)).toHaveTextContent(/lifetime/i);
    expect(
      live.getByText(
        '$0.12 of the spending is an estimate and may still change.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/may still change/)).toHaveLength(1);
  });

  it('ADW-49 shows the spending one page at a time, and a newer read starts again', async () => {
    const asked = onSpending(secondPage);
    const shown = render(view(paged()));
    expect(mode('Live').getByText(/model-page-one/)).toBeInTheDocument();
    expect(mode('Live').queryByText(/model-page-two/)).not.toBeInTheDocument();
    await nextPage();
    expect(await screen.findByText(/model-page-two/)).toBeInTheDocument();
    expect(asked).toEqual([
      { mode: 'live', after: spendingEntry('model-page-one').scope },
    ]);
    // A newer read starts again: its pages never join older ones.
    shown.rerender(
      view({ ...paged(), observedAt: '2026-01-02T00:01:00.000Z' }),
    );
    expect(screen.queryByText(/model-page-two/)).not.toBeInTheDocument();
  });

  it('ADW-70 the button keeps the focus while the next page is read', async () => {
    const answer = Promise.withResolvers<Response>();
    onSpending(() => answer.promise);
    render(view(paged()));
    await nextPage();
    const button = mode('Live').getByRole('button', { name: /next page/i });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    answer.resolve(secondPage());
    await screen.findByText(/model-page-two/);
  });

  it('ADW-9 says a next page could not be read, keeping what was read and the way to ask again', async () => {
    onSpending(() => problem(503, 'unavailable'));
    render(view(paged()));
    await nextPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The next page could not be loaded.',
    );
    expect(mode('Live').getByText(/model-page-one/)).toBeInTheDocument();
    expect(
      mode('Live').getByRole('button', { name: /next page/i }),
    ).toBeEnabled();
  });

  it.each([403, 404])(
    'ADW-5 a next page answered %s reads as not available, and the pages before go',
    async (status) => {
      onSpending(() => problem(status, 'not_available'));
      render(view(paged()));
      await nextPage();
      expect(
        await mode('Live').findByText(
          'Spending is not available for this account.',
        ),
      ).toBeInTheDocument();
      expect(
        mode('Live').queryByText(/settled \$1\.00/),
      ).not.toBeInTheDocument();
      expect(
        mode('Live').queryByRole('button', { name: /next page/i }),
      ).not.toBeInTheDocument();
    },
  );

  it('AW-17 a next page refused for the session ends the scope', async () => {
    onSpending(() => problem(401, 'unauthenticated'));
    render(<OwnerScope ownerTag={OWNER_TAG}>{view(paged())}</OwnerScope>);
    await nextPage();
    expect(
      await screen.findByText(/Your session needs refreshing/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/model-page-one/)).not.toBeInTheDocument();
  });

  it.each([
    ['of an account', usage()],
    ['without an account', missingAccount()],
  ])(
    'ADW-52 shows when the figures %s were observed in local time',
    (_name, read) => {
      render(view(read));
      expect(
        screen.getByText(/Observed at/).querySelector('time'),
      ).toHaveAttribute('datetime', read.observedAt);
    },
  );

  it('ADW-7 keeps negative headroom negative', () => {
    const read = usage();
    const accountLimit = read.modes.live.limits[0];
    if (accountLimit) {
      accountLimit.remainingMicrousd = '-1500000';
    }
    render(view(read));
    expect(limitRow(mode('Live'), /^Account lifetime/)).toHaveTextContent(
      '-$1.50',
    );
  });

  it('ADW-8 shows a limit that is not set as not set, never as zero', () => {
    render(view(usage({ live: null })));
    const row = limitRow(mode('Live'), /^Account lifetime/);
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

describe('UsageView without held amounts', () => {
  it.fails('ADW-89 shows no column of what running work holds', () => {
    render(view(usage()));
    expect(
      screen.queryByRole('columnheader', { name: 'Held' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/held \$/)).not.toBeInTheDocument();
  });

  it.fails('ADW-90 shows nothing below zero as what remains of a limit', () => {
    const read = usage();
    const [first] = read.modes.live.limits;
    if (first === undefined) {
      throw new Error('the fixture has a limit');
    }
    first.remainingMicrousd = '-1230000';
    render(view(read));
    expect(screen.queryByText('-$1.23')).not.toBeInTheDocument();
  });
});
