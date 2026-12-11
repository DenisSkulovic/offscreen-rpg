import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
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

function show(userId: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountListScreen ownerTag={OWNER_TAG} userId={userId} />
    </QueryClientProvider>,
  );
}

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

    await userEvent.clear(filter);
    await userEvent.type(filter, 'me');
    expect(screen.getByRole('link', { name: 'Ada' })).toBeInTheDocument();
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
});
