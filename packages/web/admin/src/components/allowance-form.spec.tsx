import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryObserver } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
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

const form = (read: AccountUsage, gone = false) => (
  <AllowanceForm
    ownerTag={OWNER_TAG}
    targetUserId="u1"
    usage={read}
    current
    gone={gone}
  />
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
    /** The figures may no longer be read. */
    lose: () => {
      view.rerender(form(read, true));
    },
  };
}

const radio = (name: 'Scripted' | 'Live') =>
  screen.getByRole('radio', { name });

const chooseLive = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(radio('Live'));

describe('AllowanceForm', () => {
  it('ADW-12 ADW-19 changes the chosen mode only and names it in the outcome', async () => {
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

  it('ADW-84 previews the change from the limit of the chosen mode', async () => {
    const { user } = show();
    await chooseLive(user);
    await fillDraft(user, '500');
    expect(
      screen.getByText('Lifetime limit from $10.00 to $500.00.'),
    ).toBeInTheDocument();
  });

  it('ADW-20 ADW-28 ADW-55 a refusal is not saved: the figures are read again and nothing is sent by itself', async () => {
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

  it('ADW-79 a first limit below what is already spent needs the confirmation too', async () => {
    onWrite(ALLOWANCE_WRITES, saved);
    const spent = usage({ live: null });
    // What the mode has spent in all, which no limit counts yet.
    const everything = {
      scope: { source: null, provider: null, item: null },
      settledMicrousd: '2000000',
      heldMicrousd: '500000',
    };
    const live = {
      ...spent.modes.live,
      spending: { scopes: [everything], next: null },
    };
    const { user } = show({ ...spent, modes: { ...spent.modes, live } });
    await chooseLive(user);
    await submitDraft(user, '1');
    expect(screen.getByText(/-\$1\.50/)).toHaveTextContent(
      'Remaining after this change',
    );
    expect(
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ }),
    ).toBeInvalid();
  });

  it('ADW-62 the outcome stays the same element when the figures are gone, and takes no focus again', async () => {
    onWrite(ALLOWANCE_WRITES, saved);
    const read = usage();
    const { user, lose } = show(read);
    await submitDraft(user, '1000');
    const outcome = await screen.findByText(/Saved to the scripted mode/);
    outcome.blur();
    lose();
    expect(screen.getByText(/Saved to the scripted mode/)).toBe(outcome);
    expect(outcome).not.toHaveFocus();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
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
    'ADW-21 ADW-28 ADW-55 ADW-57 after %s retries only on request, with the identical frozen command',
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
      // What went wrong stands before the fields and their button.
      expect(
        retryButton().compareDocumentPosition(amountField()) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(writes).toHaveLength(1);
      // The change may have been saved, so the figures are read again.
      expect(figures).toHaveBeenCalledTimes(2);

      await user.click(retryButton());
      await screen.findByText('Saved to the scripted mode as version 9.');
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
    },
  );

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
