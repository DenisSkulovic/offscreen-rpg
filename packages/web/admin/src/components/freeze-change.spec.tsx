import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryObserver } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  changeFreeze,
  findDialog,
  freezeButton,
  paste,
  retryButton,
} from '../../test/fixtures/actions';
import {
  onWrite,
  problem,
  ACCOUNT_FREEZE_WRITES,
  PLATFORM_FREEZE_WRITES,
} from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { ACCOUNT_ID, OWNER_TAG, change } from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { FreezeChange, type FreezeChangeProps } from './freeze-change';

const applied = (version: string) => () =>
  Response.json({ status: 'applied', version });

/** An account's freeze, beside a reader of its state, to see when that is asked for again. */
function show(props: Partial<FreezeChangeProps> = {}) {
  const client = scopedQueryClient();
  const state = vi.fn(() => Promise.resolve(null));
  new QueryObserver(client, {
    queryKey: ['state'],
    queryFn: state,
    staleTime: Infinity,
  }).subscribe(() => undefined);
  const freeze = (next: Partial<FreezeChangeProps>) => (
    <FreezeChange
      ownerTag={OWNER_TAG}
      userId="u1"
      accountId={ACCOUNT_ID}
      state={null}
      unfreezeEffect="Calls are allowed again."
      readKey={['state']}
      current
      {...props}
      {...next}
    />
  );
  const { rerender } = renderWithClient(freeze({}), client);
  return {
    state,
    user: userEvent.setup(),
    reread: (next: Partial<FreezeChangeProps>) => {
      rerender(freeze(next));
    },
  };
}

describe('FreezeChange', () => {
  it('ADW-14 ADW-18 ADW-55 ADW-64 ADW-19 requires a reason, sends it with the version just read, names the change and reads again', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, applied('1'));
    const { user, state } = show();
    await user.click(freezeButton('Freeze'));
    const dialog = within(await findDialog('Freeze'));
    const confirm = dialog.getByRole('button', { name: 'Freeze this account' });
    await user.click(confirm);
    const reason = dialog.getByRole('textbox', { name: 'Reason' });
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription(
      'Recorded with the change. Enter a reason: one short line of plain text.',
    );
    expect(writes).toHaveLength(0);
    await paste(user, reason, 'Runaway spending');
    expect(reason).toBeValid();
    await user.click(confirm);
    await screen.findByText(/Saved to this account’s freeze as version 1/);
    expect(writes[0]?.body).toEqual({
      accountId: ACCOUNT_ID,
      frozen: true,
      expectedVersion: null,
      reason: 'Runaway spending',
    });
    await waitFor(() => {
      expect(state).toHaveBeenCalledTimes(2);
    });
  });

  it.each([
    [
      'the account by its name and reference',
      { accountName: 'Ada Marsh' },
      ['This account: Ada Marsh', 'Reference: u1'],
      'Freeze this account',
    ],
    [
      'an account whose name the page does not have by its reference',
      {},
      ['This account', 'Reference: u1'],
      'Freeze this account',
    ],
    [
      'the whole platform',
      { userId: null, accountId: null },
      ['The whole platform'],
      'Freeze the whole platform',
    ],
  ])(
    'ADW-77 the dialog names %s, also on its button',
    async (name, props, words, button) => {
      const { user } = show(props);
      await user.click(freezeButton('Freeze'));
      const dialog = await findDialog('Freeze');
      for (const word of words) {
        expect(dialog).toHaveTextContent(word);
      }
      expect(
        within(dialog).getByRole('button', { name: button }),
      ).toBeInTheDocument();
    },
  );

  it('ADW-18 ADW-64 unfreezes what is frozen, naming the platform and sending no account', async () => {
    const writes = onWrite(PLATFORM_FREEZE_WRITES, applied('5'));
    const { user } = show({
      userId: null,
      accountId: null,
      state: change(true, '4'),
    });
    await changeFreeze(user, 'Unfreeze', 'Fixed');
    await screen.findByText(/Saved to the platform’s freeze as version 5/);
    expect(writes[0]?.body).toEqual({
      frozen: false,
      expectedVersion: '4',
      reason: 'Fixed',
    });
  });

  it('ADW-20 ADW-21 ADW-19 says a refused change was not saved and an unknown one may have been', async () => {
    const writes = onWrite(
      ACCOUNT_FREEZE_WRITES,
      () => problem(409, 'freeze_revision_mismatch'),
      () => problem(503, 'outcome_unknown'),
      () => Response.json({ status: 'sameCommand', version: '1' }),
    );
    const { user } = show();
    await changeFreeze(user, 'Freeze', 'First');
    await screen.findByText(/Not saved to this account’s freeze/);
    await changeFreeze(user, 'Freeze', 'Second');
    await screen.findByText(/may or may not have been saved/);
    await user.click(retryButton());
    await screen.findByText(/Already saved to this account’s freeze/);
    expect(writes[2]).toEqual(writes[1]);
  });

  it('ADW-27 opens and closes the dialog with the keyboard, and returns focus to its button', async () => {
    const { user } = show();
    await user.tab();
    expect(freezeButton('Freeze')).toHaveFocus();
    await user.keyboard('{Enter}');
    const dialog = await findDialog('Freeze');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(freezeButton('Freeze')).toHaveFocus();
    });
  });

  it('ADW-17 offers no change while the state is being read or could not be', () => {
    show({ current: false });
    expect(freezeButton('Freeze')).toBeDisabled();
    expect(
      screen.getByText(
        'The freeze can be changed once its state is read again.',
      ),
    ).toBeInTheDocument();
  });

  it('ADW-70 ADW-73 while a change is sent its button keeps the focus and opens nothing', async () => {
    const answer = Promise.withResolvers<null>();
    server.use(
      http.put(ACCOUNT_FREEZE_WRITES, async () => {
        await answer.promise;
        return applied('1')();
      }),
    );
    const { user } = show();
    await changeFreeze(user, 'Freeze', 'Stop');
    await waitFor(() => {
      expect(freezeButton('Freeze')).toHaveFocus();
    });
    expect(freezeButton('Freeze')).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer.resolve(null);
    await screen.findByText(/Saved to this account’s freeze/);
  });

  it('ADW-36 an unfreeze whose effect has changed since it was opened is not sent', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, applied('5'));
    const { user, reread } = show({ state: change(true, '4') });
    await user.click(freezeButton('Unfreeze'));
    const dialog = within(await findDialog('Unfreeze'));
    await paste(user, dialog.getByRole('textbox', { name: 'Reason' }), 'Fixed');
    reread({ unfreezeEffect: 'The platform stays frozen.' });
    await user.click(
      dialog.getByRole('button', { name: 'Unfreeze this account' }),
    );
    expect(writes).toHaveLength(0);
    expect(dialog.getByText('Calls are allowed again.')).toBeVisible();
    expect(dialog.getByRole('status')).toHaveTextContent(/has changed since/);
  });

  it.each([
    [
      'was changed by another operator',
      { state: change(true, '4') },
      'What this would do has changed since it was opened. Close this and look at the state.',
    ],
    [
      'is being read or could not be read',
      { current: false },
      'The freeze can be changed once its state is read again.',
    ],
  ])(
    'ADW-36 a dialog opened before the state %s says what it said, sends nothing and says why',
    async (name, next, why) => {
      const writes = onWrite(ACCOUNT_FREEZE_WRITES, applied('5'));
      const { user, reread } = show();
      await user.click(freezeButton('Freeze'));
      const dialog = within(await findDialog('Freeze'));
      await paste(
        user,
        dialog.getByRole('textbox', { name: 'Reason' }),
        'Runaway spending',
      );
      reread(next);
      expect(dialog.getByText('Freeze spending')).toBeInTheDocument();
      expect(dialog.getByRole('status')).toHaveTextContent(why);
      await user.click(
        dialog.getByRole('button', { name: 'Freeze this account' }),
      );
      expect(await findDialog('Freeze')).toBeInTheDocument();
      expect(writes).toHaveLength(0);
    },
  );
});
