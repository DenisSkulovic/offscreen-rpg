import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { changeFreeze } from '../../test/fixtures/actions';
import {
  onWrite,
  problem,
  saved,
  PLATFORM_FREEZE_WRITES,
} from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import {
  navigate,
  onLeaveQuestion,
  WithRouter,
} from '../../test/fixtures/router';
import {
  OBSERVED,
  OWNER_TAG,
  granted,
  usageRow,
} from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { AccountListScreen } from './account-list-screen';

beforeEach(() => {
  server.use(
    http.get('*/api/admin/accounts', () =>
      HttpResponse.json({
        accounts: [granted('me', 'Ada')],
        observedAt: OBSERVED,
      }),
    ),
    http.get('*/api/admin/usage-accounts', () =>
      HttpResponse.json({
        accounts: [usageRow('me')],
        next: null,
        observedAt: OBSERVED,
      }),
    ),
  );
});

function show(canFreezePlatform: boolean) {
  renderWithClient(
    <WithRouter>
      <AccountListScreen
        ownerTag={OWNER_TAG}
        userId="me"
        canFreezePlatform={canFreezePlatform}
      />
    </WithRouter>,
  );
  return userEvent.setup();
}

describe('AccountListScreen', () => {
  it('ADW-3 ADW-34 ADW-35 lists the granted and the Usage accounts, and without the grant neither offers nor reads the platform freeze', async () => {
    show(false);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Accounts' }),
    ).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Ada' })).toBeVisible();
    expect(await screen.findByRole('link', { name: 'me' })).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Freeze' }),
    ).not.toBeInTheDocument();
  });

  it('ADW-35 ADW-36 freezes the platform with a reason', async () => {
    server.use(
      http.get('*/api/admin/freeze', () =>
        HttpResponse.json({ freeze: null, observedAt: OBSERVED }),
      ),
    );
    const writes = onWrite(PLATFORM_FREEZE_WRITES, saved);
    const user = show(true);
    await changeFreeze(user, 'Freeze', 'Stop all');
    await screen.findByText(/Saved to the platform’s freeze as version 9/);
    expect(writes.map((write) => write.body)).toEqual([
      { frozen: true, expectedVersion: null, reason: 'Stop all' },
    ]);
  });

  it('ADW-23 every link asks before it leaves an unconfirmed freeze', async () => {
    const question = onLeaveQuestion(false);
    server.use(
      http.get('*/api/admin/freeze', () =>
        HttpResponse.json({ freeze: null, observedAt: OBSERVED }),
      ),
    );
    onWrite(PLATFORM_FREEZE_WRITES, () => problem(503, 'outcome_unknown'));
    const user = show(true);
    await screen.findByRole('link', { name: 'me' });
    await changeFreeze(user, 'Freeze', 'Stop all');
    await screen.findByText(/may or may not have been saved/);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const link of links) {
      await user.click(link);
    }
    expect(question).toHaveBeenCalledTimes(3);
    expect(navigate).not.toHaveBeenCalled();
  });
});
