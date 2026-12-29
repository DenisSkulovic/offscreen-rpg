import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { findDialog, freezeButton } from '../../test/fixtures/actions';
import { problem } from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import {
  change,
  freezeRead,
  missingFreeze,
  OWNER_TAG,
  summary,
} from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { accountOptions } from '../queries';
import { AccountFreeze } from './account-freeze';

function show(
  read: ReturnType<typeof freezeRead> | ReturnType<typeof missingFreeze>,
  changeable = true,
  client = scopedQueryClient(),
) {
  server.use(
    http.get('*/api/admin/accounts/:userId/usage/freeze', () =>
      HttpResponse.json(read),
    ),
  );
  renderWithClient(
    <AccountFreeze
      ownerTag={OWNER_TAG}
      targetUserId="u1"
      changeable={changeable}
    />,
    client,
  );
  return screen.findByText(/The whole platform is/);
}

const button = () => screen.queryByRole('button', { name: /spending/ });

describe('AccountFreeze', () => {
  it('ADW-35 ADW-63 shows both freezes and offers the change the grant allows', async () => {
    await show(freezeRead());
    expect(screen.getByText(/The whole platform is/)).toBeInTheDocument();
    expect(screen.getByText(/This account is/)).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it('ADW-77 the dialog names the account as the page read it', async () => {
    const client = scopedQueryClient();
    client.setQueryData(accountOptions(OWNER_TAG, 'u1').queryKey, summary);
    await show(freezeRead(), true, client);
    await userEvent.setup().click(freezeButton('Freeze'));
    expect(await findDialog('Freeze')).toHaveTextContent(
      `This account: ${summary.name}`,
    );
  });

  it('ADW-42 asks for no account summary of its own', async () => {
    let asked = 0;
    server.use(
      http.get('*/api/admin/accounts/:userId', () => {
        asked += 1;
        return Response.json(summary);
      }),
    );
    await show(freezeRead());
    await userEvent.setup().click(freezeButton('Freeze'));
    await findDialog('Freeze');
    expect(asked).toBe(0);
  });

  it.each([403, 404])(
    'ADW-5 ADW-77 the dialog drops the name once the summary read is refused with %s',
    async (status) => {
      server.use(
        http.get('*/api/admin/accounts/:userId', () =>
          problem(status, 'not_available'),
        ),
      );
      const client = scopedQueryClient();
      const options = accountOptions(OWNER_TAG, 'u1');
      client.setQueryData(options.queryKey, summary);
      await expect(
        client.query({ ...options, staleTime: 0, retry: false }),
      ).rejects.toThrow();
      await show(freezeRead(), true, client);
      await userEvent.setup().click(freezeButton('Freeze'));
      const dialog = await findDialog('Freeze');
      expect(dialog).toHaveTextContent('Reference: u1');
      expect(dialog).not.toHaveTextContent(summary.name);
    },
  );

  it('ADW-63 offers no change without the grant', async () => {
    await show(freezeRead(), false);
    expect(button()).toBeNull();
  });

  it('ADW-35 says nothing of an account that does not exist', async () => {
    await show(missingFreeze());
    expect(screen.queryByText(/This account is/)).not.toBeInTheDocument();
    expect(button()).toBeNull();
  });

  it.each([
    [null, /New provider calls are allowed again, within the allowance/],
    [change(true, '2'), /the whole platform is.*until that is unfrozen too/],
  ])(
    'ADW-65 the unfreeze dialog promises calls only when the platform is not frozen',
    async (platformFreeze, words) => {
      await show(
        freezeRead({ accountFreeze: change(true, '4'), platformFreeze }),
      );
      expect(screen.getByText('This account is frozen.')).toBeInTheDocument();
      await userEvent.setup().click(freezeButton('Unfreeze'));
      expect(await findDialog('Unfreeze')).toHaveTextContent(words);
    },
  );
});
