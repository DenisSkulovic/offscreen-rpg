import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  amountField,
  changeFreeze,
  findDialog,
  findFreezeButton,
  paste,
  queryRetryButton,
  reasonField,
  retryButton,
  submitButton,
  submitDraft,
} from '../../test/fixtures/actions';
import {
  onWrite,
  problem,
  saved,
  ACCOUNT_FREEZE_WRITES,
  ALLOWANCE_WRITES,
} from '../../test/fixtures/answers';
import {
  ACCOUNT_ID,
  OBSERVED,
  OTHER_ACCOUNT_ID,
  OWNER_TAG,
  change,
  missingAccount,
  summary,
  usage,
} from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { AccountDetailScreen } from './account-detail-screen';

let usageReads: number;
/** What each usage read answers; by default the scripted account limit's version grows with each read. */
let nextUsage: () =>
  ReturnType<typeof usage> | ReturnType<typeof missingAccount>;

beforeEach(() => {
  usageReads = 0;
  nextUsage = () => usage({ scripted: String(2 + usageReads) });
  server.use(
    http.get('*/api/admin/accounts/:userId', () => HttpResponse.json(summary)),
    http.get('*/api/admin/accounts/:userId/usage', () => {
      usageReads += 1;
      return HttpResponse.json(nextUsage());
    }),
  );
});

function show(canSetAllowance = true, canReadSummary = true) {
  render(
    <OwnerScope ownerTag={OWNER_TAG}>
      <AccountDetailScreen
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        canSetAllowance={canSetAllowance}
        canReadSummary={canReadSummary}
      />
    </OwnerScope>,
  );
  return userEvent.setup();
}

/** Opens the screen and waits for the figures and, with the grant, the form. */
async function open() {
  const user = show();
  await screen.findByRole('textbox', { name: 'New lifetime limit (USD)' });
  return user;
}

const form = () => screen.queryByRole('form');

const refresh = async (user: ReturnType<typeof userEvent.setup>) => {
  const before = usageReads;
  await user.click(screen.getByRole('button', { name: 'Refresh figures' }));
  await waitFor(() => {
    expect(usageReads).toBeGreaterThan(before);
  });
};

const failNextReads = () => {
  server.use(
    http.get('*/api/admin/accounts/:userId/usage', () => {
      usageReads += 1;
      return problem(503, 'unavailable');
    }),
  );
};

const unknown = () => problem(503, 'outcome_unknown');
const notConfirmed = () => screen.queryByText(/may or may not have been saved/);

describe('reading an account', () => {
  it('ADW-6 shows the summary and both modes of the figures', async () => {
    show();
    expect(await screen.findByText('Name: Ada')).toBeInTheDocument();
    for (const heading of [
      'Scripted mode (simulated amounts, not real money)',
      'Live mode (real provider expense)',
    ]) {
      expect(
        await screen.findByRole('region', { name: heading }),
      ).toBeInTheDocument();
    }
  });

  it('ADW-5 asks for no summary the operator cannot be granted', async () => {
    let asked = 0;
    server.use(
      http.get('*/api/admin/accounts/:userId', () => {
        asked += 1;
        return problem(404, 'not_available');
      }),
    );
    show(true, false);
    await screen.findByRole('textbox', { name: 'New lifetime limit (USD)' });
    expect(
      screen.getByText('The account summary is not available.'),
    ).toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('ADW-5 ADW-9 keeps "not available" and "unavailable" apart, and offers no form for either', async () => {
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(404, 'not_available'),
      ),
    );
    const user = show();
    expect(
      await screen.findByText('Usage is not available for this account.'),
    ).toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();

    failNextReads();
    await refresh(user);
    expect(
      await screen.findByText('Usage could not be read right now.'),
    ).toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();
  });

  it('ADW-5 the account summary reads "not available" for a refusal', async () => {
    server.use(
      http.get('*/api/admin/accounts/:userId', () =>
        problem(403, 'not_available'),
      ),
    );
    show();
    expect(
      await screen.findByText('The account summary is not available.'),
    ).toBeInTheDocument();
  });

  it('ADW-9 a failed account summary says so and offers a retry', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/admin/accounts/:userId', () => {
        reads += 1;
        return problem(503, 'unavailable');
      }),
    );
    const user = show();
    await screen.findByText('The account summary could not be read right now.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
  });

  it('ADW-11 ADW-29 ADW-35 offers no form and no freeze button without an allowance grant, and reads once', async () => {
    show(false);
    await screen.findByText(`Usage account ${ACCOUNT_ID}`);
    expect(form()).not.toBeInTheDocument();
    const freeze = screen.getByRole('region', { name: 'Freeze' });
    expect(within(freeze).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('This account is not frozen.')).toBeInTheDocument();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(usageReads).toBe(1);
  });

  it.todo(
    "ADW-25 shows each feature with its holding, limit, today's use and last change",
  );
  it.todo(
    'ADW-26 grants, revokes or limits a feature with a reason and an honest outcome',
  );
});

describe('setting a lifetime limit', () => {
  it('ADW-12 ADW-18 ADW-19 sends the version just read, shows the receipt and reads the figures again', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const user = await open();
    await submitDraft(user, '12');
    await screen.findByText('Saved to the scripted mode as version 9.');
    expect(writes[0]?.body).toMatchObject({
      mode: 'scripted',
      accountId: ACCOUNT_ID,
      expectedVersion: '3',
      limitMicrousd: '12000000',
    });
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
  });

  it('ADW-8 ADW-18 gives a missing account a first allowance', async () => {
    nextUsage = missingAccount;
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const user = await open();
    expect(
      screen.getByText('This user has no Usage account.'),
    ).toBeInTheDocument();
    await submitDraft(user, '12');
    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.body).toMatchObject({
      accountId: null,
      expectedVersion: null,
      mode: 'scripted',
    });
  });

  it('ADW-22 an account appearing where there was none keeps the outcome and empties the draft', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    nextUsage = () => (writes.length === 0 ? missingAccount() : usage());
    const user = await open();
    await submitDraft(user, '12');
    await screen.findByText(`Usage account ${ACCOUNT_ID}`);
    expect(
      screen.getByRole('region', { name: 'Live mode (real provider expense)' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Saved to the scripted mode/)).toBeInTheDocument();
    expect(amountField()).toHaveValue('');
  });

  it('ADW-10 ADW-17 marks old figures with their read time and starts no change after a failed refresh', async () => {
    const user = await open();
    await paste(user, amountField(), '12');
    await paste(user, reasonField(), 'Test');
    expect(submitButton()).toBeEnabled();
    failNextReads();
    await refresh(user);

    const label = await screen.findByText(/may be out of date/);
    expect(label.querySelector('time')).toHaveAttribute('datetime', OBSERVED);
    expect(submitButton()).toBeDisabled();
  });

  it('ADW-21 keeps the unconfirmed change retryable when the figures cannot be read', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, unknown, saved);
    const user = await open();
    await submitDraft(user, '12');
    await screen.findByText(/may or may not have been saved/);
    failNextReads();
    await refresh(user);
    await screen.findByText(/may be out of date/);

    await user.click(retryButton());
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]).toEqual(writes[0]);
  });

  it('ADW-22 a refresh that shows another account starts an empty draft and writes nothing', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const user = await open();
    await paste(user, amountField(), '12');
    nextUsage = () => usage({ scripted: '3', accountId: OTHER_ACCOUNT_ID });
    await refresh(user);
    await screen.findByText(`Usage account ${OTHER_ACCOUNT_ID}`);
    expect(amountField()).toHaveValue('');
    expect(writes).toHaveLength(0);
  });

  it.each([
    [
      'another account',
      () => usage({ scripted: '3', accountId: OTHER_ACCOUNT_ID }),
    ],
    ['no account', missingAccount],
  ])(
    'ADW-22 an unconfirmed change and its retry disappear when a refresh shows %s',
    async (name, next) => {
      const writes = onWrite(ALLOWANCE_WRITES, unknown);
      const user = await open();
      await submitDraft(user, '12');
      await screen.findByText(/may or may not have been saved/);
      nextUsage = next;
      await refresh(user);

      await waitFor(() => {
        expect(notConfirmed()).not.toBeInTheDocument();
      });
      expect(queryRetryButton()).not.toBeInTheDocument();
      expect(writes).toHaveLength(1);
    },
  );

  it('AW-17 removes the page, receipt and retry when the session changed', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, () =>
      problem(409, 'web_owner_changed'),
    );
    const user = await open();
    await submitDraft(user, '10');
    expect(
      await screen.findByText(/Your session needs refreshing/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Usage account/)).not.toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });
});

describe('freezing an account', () => {
  const freezeRegion = () => screen.findByRole('region', { name: 'Freeze' });

  it('ADW-35 ADW-36 freezes with the version just read and reads the figures again', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, saved);
    const user = await open();
    await changeFreeze(user, 'Freeze', 'Runaway spending');
    await screen.findByText(/Saved to this account’s freeze as version 9/);
    expect(writes[0]?.body).toMatchObject({
      accountId: ACCOUNT_ID,
      expectedVersion: null,
    });
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
  });

  it("ADW-35 shows the account's and the platform's freeze and offers to unfreeze the account", async () => {
    nextUsage = () =>
      usage({
        accountFreeze: change(true, '4'),
        platformFreeze: change(true, '2'),
      });
    show();
    const region = await freezeRegion();
    expect(region).toHaveTextContent('This account is frozen.');
    expect(region).toHaveTextContent('The whole platform is frozen.');
    expect(
      within(region).getByRole('button', { name: 'Unfreeze spending' }),
    ).toBeInTheDocument();
  });

  it.each([
    [null, /New provider calls are allowed again, within the allowance/],
    [change(true, '2'), /the whole platform is.*until that is unfrozen too/],
  ])(
    'ADW-35 the unfreeze dialog promises calls only when the platform is not frozen',
    async (platformFreeze, words) => {
      nextUsage = () =>
        usage({ accountFreeze: change(true, '4'), platformFreeze });
      const user = show();
      await user.click(await findFreezeButton('Unfreeze'));
      expect(await findDialog('Unfreeze')).toHaveTextContent(words);
    },
  );
});
