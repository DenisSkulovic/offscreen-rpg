import { QueryObserver } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  changeFreeze,
  findDialog,
  freezeButton,
  paste,
  retryButton,
} from '../../test/fixtures/actions';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import {
  onWrite,
  problem,
  ACCOUNT_FREEZE_WRITES,
  PLATFORM_FREEZE_WRITES,
} from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { ACCOUNT_ID, OWNER_TAG, change } from '../../test/fixtures/usage';
import {
  FreezeChange,
  FreezeSummary,
  type FreezeChangeProps,
} from './freeze-control';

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
  renderWithClient(
    <FreezeChange
      ownerTag={OWNER_TAG}
      userId="u1"
      accountId={ACCOUNT_ID}
      state={null}
      unfreezeEffect="Calls are allowed again."
      readKey={['state']}
      stateIsCurrent
      {...props}
    />,
    client,
  );
  return { state, user: userEvent.setup() };
}

describe('FreezeSummary', () => {
  it('ADW-35 says that nothing is frozen and that there was no change', () => {
    render(<FreezeSummary subject="This account" state={null} />);
    expect(screen.getByText('This account is not frozen.')).toBeInTheDocument();
    expect(
      screen.getByText('No freeze was ever recorded.'),
    ).toBeInTheDocument();
  });

  it('ADW-35 shows that it is frozen, and who changed it, when and why', () => {
    const view = render(
      <FreezeSummary subject="The whole platform" state={change(true, '4')} />,
    );
    expect(view.container).toHaveTextContent('The whole platform is frozen.');
    expect(view.container).toHaveTextContent(
      'Last change: frozen by operator-1',
    );
    expect(view.container).toHaveTextContent('Runaway spending');
    expect(view.container.querySelector('time')).toHaveAttribute(
      'datetime',
      change(true, '4').changedAt,
    );
  });
});

describe('FreezeChange', () => {
  it('ADW-35 ADW-36 requires a reason, sends it with the version just read, names the change and reads again', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, applied('1'));
    const { user, state } = show();
    await user.click(freezeButton('Freeze'));
    const dialog = within(await findDialog('Freeze'));
    const confirm = dialog.getByRole('button', { name: 'Freeze' });
    expect(confirm).toBeDisabled();
    await paste(
      user,
      dialog.getByRole('textbox', { name: 'Reason' }),
      'Runaway spending',
    );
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

  it('ADW-36 unfreezes what is frozen, naming the platform and sending no account', async () => {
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

  it('ADW-36 says a refused change was not saved and an unknown one may have been', async () => {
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
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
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

  it('ADW-17 ADW-36 offers no change while the state is being read or could not be', () => {
    show({ stateIsCurrent: false });
    expect(freezeButton('Freeze')).toBeDisabled();
  });
});
