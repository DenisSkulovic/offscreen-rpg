import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryObserver } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { AccountUsage } from '@offscreen/admin/schemas';
import {
  amountField,
  fillDraft,
  paste,
  queryRetryButton,
  retryButton,
  submitButton,
  submitDraft,
} from '../../test/fixtures/actions';
import {
  onWrite,
  problem,
  saved,
  ALLOWANCE_WRITES,
} from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { OWNER_TAG, usage } from '../../test/fixtures/usage';
import { accountUsageOptions } from '../queries';
import { AllowanceForm } from './allowance-form';

const form = (read: AccountUsage) => (
  <AllowanceForm ownerTag={OWNER_TAG} targetUserId="u1" usage={read} current />
);

/** Renders the form beside a reader of the figures, to see when they are asked for again. */
function show(read: AccountUsage = usage()) {
  const client = scopedQueryClient();
  const figures = vi.fn(() => Promise.resolve(usage()));
  new QueryObserver(client, {
    queryKey: accountUsageOptions(OWNER_TAG, 'u1').queryKey,
    queryFn: figures,
    staleTime: Infinity,
  }).subscribe(() => undefined);
  const view = renderWithClient(form(read), client);
  return {
    figures,
    user: userEvent.setup(),
    reread: (next: AccountUsage) => {
      view.rerender(form(next));
    },
  };
}

const radio = (name: 'Scripted' | 'Live') =>
  screen.getByRole('radio', { name });

const chooseLive = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(radio('Live'));

describe('AllowanceForm', () => {
  it('ADW-12 changes the chosen mode only and names it in the outcome', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const { user } = show(usage({ live: null }));
    expect(
      screen.getByRole('radiogroup', { name: 'Mode' }),
    ).toHaveAccessibleDescription(
      "Sets the scripted mode's account lifetime limit (simulated amounts, not real money).",
    );
    await chooseLive(user);
    expect(
      screen.getByText(
        "Sets the live mode's account lifetime limit (real provider expense).",
      ),
    ).toBeInTheDocument();
    await submitDraft(user, '5');
    expect(
      await screen.findByText('Saved to the live mode as version 9.'),
    ).toBeInTheDocument();
    // Its account limit is not set, so there is no version to replace.
    expect(writes[0]?.body).toMatchObject({
      mode: 'live',
      expectedVersion: null,
      limitMicrousd: '5000000',
    });
  });

  it('ADW-20 ADW-28 a refusal is not saved: the figures are read again and nothing is sent by itself', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, () =>
      problem(409, 'allowance_revision_mismatch'),
    );
    const { user, figures } = show();
    await chooseLive(user);
    await submitDraft(user, '10');
    expect(
      await screen.findByText(/limit changed after you read it/),
    ).toHaveTextContent(/^Not saved to the live mode: /);
    await waitFor(() => {
      expect(figures).toHaveBeenCalledTimes(2);
    });
    expect(queryRetryButton()).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
    expect(amountField()).toBeEnabled();
  });

  it('ADW-18 ADW-19 after a saved change and the read, submits a second one with a new ID and the version just read', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const { user, figures, reread } = show();
    await submitDraft(user, '10');
    await screen.findByText(/Saved to the scripted mode/);
    await waitFor(() => {
      expect(figures).toHaveBeenCalledTimes(2);
    });
    reread(usage({ scripted: '4' }));
    await submitDraft(user, '11');
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]?.commandId).not.toBe(writes[0]?.commandId);
    expect(writes[1]?.body).toMatchObject({ expectedVersion: '4' });
  });

  it('ADW-28 pressed twice at once, sends one change', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const { user } = show();
    await fillDraft(user, '10');
    act(() => {
      submitButton().click();
      submitButton().click();
    });
    await screen.findByText('Saved to the scripted mode as version 9.');
    expect(writes).toHaveLength(1);
  });

  it('ADW-27 chooses the mode with the keyboard', async () => {
    const { user } = show();
    await user.tab();
    expect(radio('Scripted')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(radio('Live')).toBeChecked();
    expect(radio('Live')).toHaveFocus();
    expect(
      screen.getByText(
        "Sets the live mode's account lifetime limit (real provider expense).",
      ),
    ).toBeInTheDocument();
  });

  it('ADW-18 ADW-20 after a stale version waits for a new submit, with a new ID and the version just read', async () => {
    const writes = onWrite(
      ALLOWANCE_WRITES,
      () => problem(409, 'allowance_revision_mismatch'),
      saved,
    );
    const { user, reread } = show();
    await submitDraft(user, '10');
    await screen.findByText(/limit changed after you read it/);
    reread(usage({ scripted: '4' }));
    expect(writes).toHaveLength(1);
    await submitDraft(user, '10');
    await screen.findByText(/Saved to the scripted mode/);
    expect(writes[1]?.commandId).not.toBe(writes[0]?.commandId);
    expect(writes[1]?.body).toMatchObject({ expectedVersion: '4' });
  });

  it.each([
    ['a lost response', () => HttpResponse.error()],
    ['an unknown outcome', () => problem(503, 'outcome_unknown')],
    ['an unreadable success', () => HttpResponse.json({ status: 'applied' })],
  ])(
    'ADW-21 ADW-28 after %s retries only on request, with the identical frozen command',
    async (name, failure) => {
      const writes = onWrite(ALLOWANCE_WRITES, failure, saved);
      const { user, figures } = show();
      await submitDraft(user, '10');
      expect(
        await screen.findByText(
          'Not confirmed: the change to the scripted mode may or may not have been saved.',
        ),
      ).toBeInTheDocument();
      expect(amountField()).toBeDisabled();
      expect(submitButton()).toBeDisabled();
      expect(writes).toHaveLength(1);
      // The change may have been saved, so the figures are read again.
      expect(figures).toHaveBeenCalledTimes(2);

      await user.click(retryButton());
      await screen.findByText('Saved to the scripted mode as version 9.');
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
    },
  );

  it('ADW-23 warns before leaving while an unconfirmed change waits for its retry', async () => {
    onWrite(ALLOWANCE_WRITES, () => problem(503, 'outcome_unknown'));
    const { user } = show();
    await submitDraft(user, '10');
    await screen.findByText(/may or may not have been saved/);
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it("ADW-22 another version of the chosen mode's limit empties the draft and its confirmation", async () => {
    const { user, reread } = show();
    await paste(user, amountField(), '1');
    await user.click(
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ }),
    );
    reread(usage({ scripted: '4' }));
    expect(amountField()).toHaveValue('');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it("ADW-22 a change of the other mode's limit keeps the draft", async () => {
    const { user, reread } = show();
    await paste(user, amountField(), '12');
    reread(usage({ live: '8' }));
    expect(amountField()).toHaveValue('12');
  });

  it('ADW-22 an unconfirmed change survives a new version and retries its own mode', async () => {
    const writes = onWrite(
      ALLOWANCE_WRITES,
      () => problem(503, 'outcome_unknown'),
      saved,
    );
    const { user, reread } = show();
    await chooseLive(user);
    await submitDraft(user, '12');
    await screen.findByText(
      /change to the live mode may or may not have been saved/,
    );
    reread(usage({ live: '8' }));

    await user.click(retryButton());
    await screen.findByText('Saved to the live mode as version 9.');
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[1]?.body).toMatchObject({
      mode: 'live',
      expectedVersion: '7',
    });
  });
});
