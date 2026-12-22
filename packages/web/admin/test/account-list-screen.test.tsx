import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountListScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const account = (userId: string, name: string) => ({
  userId,
  name,
  createdAt: '2026-01-01T00:00:00.000Z',
});

function answer(accounts: ReturnType<typeof account>[]) {
  server.use(
    http.get('*/api/admin/accounts', () =>
      HttpResponse.json({
        accounts,
        observedAt: '2026-01-02T00:00:00.000Z',
      }),
    ),
  );
}

function show(userId: string, canFreezePlatform = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountListScreen
        ownerTag={OWNER_TAG}
        userId={userId}
        canFreezePlatform={canFreezePlatform}
      />
    </QueryClientProvider>,
  );
}

const usageRow = (userId: string, frozen = false) => ({
  userId,
  createdAt: '2026-01-01T00:00:00.000Z',
  frozen,
  modes: {
    scripted: {
      allowanceMicrousd: null,
      spentMicrousd: '0',
      provisionalMicrousd: '0',
    },
    live: {
      allowanceMicrousd: '10000000',
      spentMicrousd: '2500000',
      provisionalMicrousd: '120000',
    },
  },
});

/** The Usage account list answers one page per `after`. */
function answerUsage(
  pages: Partial<
    Record<
      string,
      { accounts: ReturnType<typeof usageRow>[]; next: string | null }
    >
  >,
) {
  server.use(
    http.get('*/api/admin/usage-accounts', ({ request }) => {
      const after = new URL(request.url).searchParams.get('after') ?? '';
      return HttpResponse.json({
        ...pages[after],
        observedAt: '2026-01-02T00:00:00.000Z',
      });
    }),
  );
}

beforeEach(() => {
  answerUsage({ '': { accounts: [], next: null } });
});

describe('AccountListScreen', () => {
  it('ADW-3 links granted accounts, offers My account and filters locally', async () => {
    answer([account('me', 'Ada'), account('other', 'Grace')]);
    show('me');
    expect(
      await screen.findByRole('link', { name: 'My account' }),
    ).toHaveAttribute('href', '/control/me');

    const filter = screen.getByLabelText('Filter by name or exact reference');
    await userEvent.type(filter, 'gra');
    expect(screen.getByRole('link', { name: 'Grace' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ada' })).not.toBeInTheDocument();
    expect(window.location.search).toBe('?filter=gra');

    await userEvent.clear(filter);
    expect(window.location.search).toBe('');
    await userEvent.type(filter, 'me');
    expect(screen.getByRole('link', { name: 'Ada' })).toBeInTheDocument();
  });

  it('ADW-3 the field follows the address when it changes from elsewhere', async () => {
    answer([account('me', 'Ada'), account('other', 'Grace')]);
    show('me');
    const filter = await screen.findByLabelText(
      'Filter by name or exact reference',
    );
    await userEvent.type(filter, 'gra');
    act(() => {
      window.history.pushState(null, '', '/control');
    });
    expect(filter).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Ada' })).toBeInTheDocument();
  });

  it('ADW-3 ADW-29 opens with the filter in the address and reads once', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/admin/accounts', () => {
        reads += 1;
        return HttpResponse.json({
          accounts: [account('me', 'Ada'), account('other', 'Grace')],
          observedAt: '2026-01-02T00:00:00.000Z',
        });
      }),
    );
    window.history.replaceState(null, '', '/control?filter=Ada');
    show('me');
    expect(
      await screen.findByRole('link', { name: 'Ada' }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Filter by name or exact reference'),
    ).toHaveValue('Ada');
    expect(
      screen.queryByRole('link', { name: 'Grace' }),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('Filter by name or exact reference'),
      'x',
    );
    expect(reads).toBe(1);
  });

  it('ADW-9 says the accounts are loading', async () => {
    answer([]);
    show('me');
    expect(screen.getByText('Loading accounts…')).toBeInTheDocument();
    await screen.findByText('No accounts are granted to you.');
  });

  it('ADW-3 has no My account shortcut when the operator is not granted', async () => {
    answer([account('other', 'Grace')]);
    show('me');
    await screen.findByRole('link', { name: 'Grace' });
    expect(
      screen.queryByRole('link', { name: 'My account' }),
    ).not.toBeInTheDocument();
  });

  it('ADW-4 says so when nothing is granted', async () => {
    answer([]);
    show('me');
    expect(
      await screen.findByText('No accounts are granted to you.'),
    ).toBeInTheDocument();
  });

  it('ADW-9 offers a manual retry when the read fails', async () => {
    server.use(
      http.get(
        '*/api/admin/accounts',
        () => new HttpResponse(null, { status: 503 }),
      ),
    );
    show('me');
    expect(
      await screen.findByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });

  it('ADW-5 says the accounts are not available, without saying why', async () => {
    server.use(
      http.get('*/api/admin/accounts', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Refused',
            status: 403,
            code: 'not_available',
          },
          { status: 403 },
        ),
      ),
    );
    show('me');
    expect(
      await screen.findByText('Accounts are not available.'),
    ).toBeInTheDocument();
  });
});

const usageList = () => screen.findByRole('region', { name: 'Usage accounts' });

describe('Usage accounts', () => {
  it('ADW-34 lists each account with its money, marks the operator and pages', async () => {
    answer([]);
    answerUsage({
      '': {
        accounts: [usageRow('me'), usageRow('other', true)],
        next: 'other',
      },
      other: { accounts: [usageRow('third')], next: null },
    });
    show('me');
    const list = await usageList();
    const mine = await within(list).findByRole('link', { name: 'me' });
    expect(mine).toHaveAttribute('href', '/control/me');
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('(you)');
    expect(rows[0]).toHaveTextContent(
      'Scripted: allowance not set, spent $0.00',
    );
    expect(rows[0]).toHaveTextContent('Live: allowance $10.00, spent $2.50');
    // Once in each row: only the live spending holds an estimate.
    expect(within(list).getAllByText(/may still change/)).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(
      'spent $2.50. $0.12 of it is an estimate and may still change.',
    );
    expect(rows[0]).not.toHaveTextContent('Frozen');
    expect(rows[1]).toHaveTextContent('Frozen');
    expect(rows[1]).not.toHaveTextContent('(you)');

    await userEvent.click(
      within(list).getByRole('button', { name: 'Next page' }),
    );
    await within(list).findByRole('link', { name: 'third' });
    await userEvent.click(
      within(list).getByRole('button', { name: 'First page' }),
    );
    await within(list).findByRole('link', { name: 'me' });
  });

  it('ADW-34 says a refused list is not available', async () => {
    answer([]);
    server.use(
      http.get('*/api/admin/usage-accounts', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Refused',
            status: 404,
            code: 'not_available',
          },
          { status: 404 },
        ),
      ),
    );
    show('me');
    expect(
      await screen.findByText('Usage accounts are not available.'),
    ).toBeInTheDocument();
  });
});

describe('freezing the platform', () => {
  it('ADW-35 is not offered without the grant, and reads nothing', async () => {
    answer([]);
    show('me');
    await screen.findByText('No Usage account yet.');
    expect(
      screen.queryByRole('region', { name: 'Freeze' }),
    ).not.toBeInTheDocument();
  });

  it('ADW-35 the platform’s unfreeze dialog says that frozen accounts stay frozen', async () => {
    answer([]);
    server.use(
      http.get('*/api/admin/freeze', () =>
        HttpResponse.json({
          freeze: {
            frozen: true,
            version: '1',
            operatorId: 'me',
            reason: 'Stop all',
            changedAt: '2026-01-02T00:00:00.000Z',
          },
          observedAt: '2026-01-02T00:00:00.000Z',
        }),
      ),
    );
    show('me', true);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Unfreeze spending' }),
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      /except for accounts that are frozen themselves/,
    );
  });

  it('ADW-35 ADW-36 freezes the platform with a reason', async () => {
    answer([]);
    const writes: unknown[] = [];
    server.use(
      http.get('*/api/admin/freeze', () =>
        HttpResponse.json({
          freeze: null,
          observedAt: '2026-01-02T00:00:00.000Z',
        }),
      ),
      http.put('*/api/admin/freeze/:commandId', async ({ request }) => {
        writes.push(await request.json());
        return HttpResponse.json({ status: 'applied', version: '1' });
      }),
    );
    show('me', true);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Freeze spending' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Stop all');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Freeze' }),
    );
    await screen.findByText(/Saved to the platform’s freeze as version 1/);
    await waitFor(() => {
      expect(writes).toEqual([
        { frozen: true, expectedVersion: null, reason: 'Stop all' },
      ]);
    });
  });
});
