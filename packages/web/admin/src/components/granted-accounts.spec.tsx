import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { problem } from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED, OWNER_TAG, granted } from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { GrantedAccounts } from './granted-accounts';

/** The granted accounts answer this; returns how often they were read. */
function answer(accounts: ReturnType<typeof granted>[]) {
  const list = { reads: 0 };
  server.use(
    http.get('*/api/admin/accounts', () => {
      list.reads += 1;
      return HttpResponse.json({ accounts, observedAt: OBSERVED });
    }),
  );
  return list;
}

function show(userId: string) {
  renderWithClient(<GrantedAccounts ownerTag={OWNER_TAG} userId={userId} />);
  return userEvent.setup();
}

const two = [granted('me', 'Ada'), granted('other', 'Grace')];
const findFilter = () =>
  screen.findByRole('searchbox', {
    name: 'Filter by name or exact reference',
  });
const link = (name: string) => screen.getByRole('link', { name });
const queryLink = (name: string) => screen.queryByRole('link', { name });
const findLink = (name: string) => screen.findByRole('link', { name });

describe('GrantedAccounts', () => {
  it('ADW-3 ADW-39 ADW-40 links granted accounts, offers My account and filters locally', async () => {
    answer(two);
    const user = show('me');
    expect(await findLink('My account')).toHaveAttribute('href', '/control/me');

    expect(link('Ada')).toHaveAttribute('dir', 'auto');
    const filter = await findFilter();
    await user.type(filter, 'gra');
    expect(link('Grace')).toBeInTheDocument();
    expect(queryLink('Ada')).not.toBeInTheDocument();
    expect(window.location.search).toBe('?filter=gra');

    await user.clear(filter);
    expect(window.location.search).toBe('');
    await user.type(filter, 'me');
    expect(link('Ada')).toBeInTheDocument();
  });

  it('ADW-39 the field follows the address when it changes from elsewhere', async () => {
    answer(two);
    const user = show('me');
    const filter = await findFilter();
    await user.type(filter, 'gra');
    act(() => {
      window.history.pushState(null, '', '/control');
    });
    expect(filter).toHaveValue('');
    expect(link('Ada')).toBeInTheDocument();
  });

  it('ADW-29 ADW-39 opens with the filter in the address and reads once', async () => {
    const list = answer(two);
    window.history.replaceState(null, '', '/control?filter=Ada');
    const user = show('me');
    expect(await findLink('Ada')).toBeInTheDocument();
    expect(await findFilter()).toHaveValue('Ada');
    expect(queryLink('Grace')).not.toBeInTheDocument();
    await user.type(await findFilter(), 'x');
    expect(list.reads).toBe(1);
  });

  it('ADW-9 says the accounts are loading', async () => {
    answer([]);
    show('me');
    expect(screen.getByText('Loading the accounts')).toBeInTheDocument();
    await screen.findByText('No accounts are granted to you.');
  });

  it('ADW-40 has no My account shortcut when the operator is not granted', async () => {
    answer([granted('other', 'Grace')]);
    show('me');
    await findLink('Grace');
    expect(queryLink('My account')).not.toBeInTheDocument();
  });

  it('ADW-39 says when no granted account matches the filter', async () => {
    answer(two);
    const user = show('me');
    await user.type(await findFilter(), 'nobody');
    expect(screen.getByRole('status')).toHaveTextContent(
      'No granted account matches.',
    );
    expect(queryLink('Ada')).not.toBeInTheDocument();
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
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The accounts could not be loaded.',
    );
  });

  it('ADW-5 says the accounts are not available, without saying why', async () => {
    server.use(
      http.get('*/api/admin/accounts', () => problem(403, 'not_available')),
    );
    show('me');
    expect(
      await screen.findByText('Accounts are not available.'),
    ).toBeInTheDocument();
  });
});
