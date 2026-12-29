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
  freezeButton,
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
  navigate,
  onLeaveQuestion,
  WithRouter,
} from '../../test/fixtures/router';
import {
  ACCOUNT_ID,
  OBSERVED,
  OTHER_ACCOUNT_ID,
  OWNER_TAG,
  change,
  freezeRead,
  missingAccount,
  missingFreeze,
  summary,
  usage,
} from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { AccountDetailScreen } from './account-detail-screen';

let usageReads: number;
let freezeReads: number;
/** What each read of the freeze answers. */
let nextFreeze: () =>
  ReturnType<typeof freezeRead> | ReturnType<typeof missingFreeze>;
/** What each usage read answers; by default the scripted account limit's version grows with each read. */
let nextUsage: () =>
  ReturnType<typeof usage> | ReturnType<typeof missingAccount>;

beforeEach(() => {
  usageReads = 0;
  nextUsage = () => usage({ scripted: String(2 + usageReads) });
  freezeReads = 0;
  nextFreeze = () => freezeRead();
  server.use(
    http.get('*/api/admin/accounts/:userId/usage/freeze', () => {
      freezeReads += 1;
      return HttpResponse.json(nextFreeze());
    }),
    http.get('*/api/admin/accounts/:userId', () => HttpResponse.json(summary)),
    http.get('*/api/admin/accounts/:userId/usage', () => {
      usageReads += 1;
      return HttpResponse.json(nextUsage());
    }),
  );
});

function show(canSetAllowance = true) {
  render(
    <OwnerScope ownerTag={OWNER_TAG}>
      <AccountDetailScreen
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        canSetAllowance={canSetAllowance}
        canReadSummary
      />
    </OwnerScope>,
    { wrapper: WithRouter },
  );
  return userEvent.setup();
}

/** The reads of the freeze after those made already answer nothing. */
function holdNextFreezeReads() {
  server.use(
    http.get(
      '*/api/admin/accounts/:userId/usage/freeze',
      () => new Promise<Response>(() => undefined),
    ),
  );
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
    expect(await screen.findByText('Ada')).toBeInTheDocument();
    for (const heading of [
      'Scripted mode (simulated amounts, not real money)',
      'Live mode (real provider expense)',
    ]) {
      expect(
        await screen.findByRole('region', { name: heading }),
      ).toBeInTheDocument();
    }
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
      await screen.findByText('The figures could not be loaded.'),
    ).toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();
  });

  it('ADW-5 figures read before are gone once a later read is refused', async () => {
    const user = await open();
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(403, 'forbidden'),
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Refresh figures' }));
    expect(
      await screen.findByText('Usage is not available for this account.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Usage account/)).not.toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();
  });

  it('ADW-11 ADW-29 ADW-35 ADW-63 offers no form and no freeze button without an allowance grant, and reads once', async () => {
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

  it.fails(
    'ADW-67 asks for the reason before it reads anything of an account',
    () => {
      show(false);
      expect(screen.getByRole('textbox', { name: 'Reason' })).toBeVisible();
      expect(usageReads).toBe(0);
    },
  );

  it.todo(
    'ADW-25 shows each feature, whether it is held, its configuration and its last change',
  );
  it.todo(
    'ADW-26 grants, revokes or configures a feature with a reason and an honest outcome',
  );
});

describe('setting a lifetime limit', () => {
  it('ADW-12 ADW-18 ADW-19 ADW-55 sends the version just read, shows the receipt and reads the figures again', async () => {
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

  it('ADW-18 ADW-51 gives a missing account a first allowance', async () => {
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
    expect(
      screen.getByText('The figures could not be refreshed.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Refresh figures' }),
    ).toHaveFocus();
    expect(label.querySelector('time')).toHaveAttribute('datetime', OBSERVED);
    expect(submitButton()).toBeDisabled();
  });

  it('ADW-21 ADW-22 keeps the unconfirmed change retryable when the figures cannot be read', async () => {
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

  it('ADW-56 an unconfirmed change that is sent again and cannot be saved now stays not confirmed', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, unknown, () =>
      problem(503, 'unavailable'),
    );
    const user = await open();
    await submitDraft(user, '12');
    await screen.findByText(/may or may not have been saved/);
    await user.click(retryButton());
    await waitFor(() => {
      expect(writes).toHaveLength(2);
      expect(usageReads).toBe(3);
    });
    expect(notConfirmed()).toBeInTheDocument();
    expect(retryButton()).toBeInTheDocument();
  });

  it('ADW-62 what became of a change stays when the account can no longer be read', async () => {
    onWrite(ALLOWANCE_WRITES, unknown);
    const user = await open();
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(404, 'not_available'),
      ),
    );
    await submitDraft(user, '12');
    await screen.findByText('Usage is not available for this account.');
    expect(notConfirmed()).toBeInTheDocument();
  });

  it.each([403, 404])(
    'ADW-62 a saved freeze stays said once its read is refused with %s',
    async (status) => {
      onWrite(ACCOUNT_FREEZE_WRITES, saved);
      const user = await open();
      server.use(
        http.get('*/api/admin/accounts/:userId/usage/freeze', () =>
          problem(status, 'not_available'),
        ),
      );
      await changeFreeze(user, 'Freeze', 'Stop');
      await screen.findByText('The account’s freeze is not available.');
      expect(
        screen.getByText(/Saved to this account’s freeze/),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /spending/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/is not frozen/)).not.toBeInTheDocument();
    },
  );

  it('ADW-23 the link back asks before it leaves an unconfirmed change', async () => {
    const question = onLeaveQuestion(false);
    onWrite(ALLOWANCE_WRITES, unknown);
    const user = await open();
    await submitDraft(user, '12');
    await screen.findByText(/may or may not have been saved/);
    await user.click(screen.getByRole('link', { name: 'All accounts' }));
    expect(question).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(retryButton()).toBeInTheDocument();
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
  it('ADW-18 ADW-55 ADW-63 freezes with the version just read and reads the freeze again', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, saved);
    const user = await open();
    await changeFreeze(user, 'Freeze', 'Runaway spending');
    await screen.findByText(/Saved to this account’s freeze as version 9/);
    expect(writes[0]?.body).toMatchObject({
      accountId: ACCOUNT_ID,
      expectedVersion: null,
    });
    await waitFor(() => {
      expect(freezeReads).toBe(2);
    });
    expect(usageReads).toBe(1);
  });

  it('ADW-17 ADW-85 a dialog open while a limit change is sent still freezes after the figures fail', async () => {
    const answer = Promise.withResolvers<null>();
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, saved);
    server.use(
      http.put(ALLOWANCE_WRITES, async () => {
        await answer.promise;
        return saved();
      }),
    );
    const user = await open();
    await submitDraft(user, '12');
    await user.click(freezeButton('Freeze'));
    const dialog = within(await findDialog('Freeze'));
    await paste(user, dialog.getByRole('textbox', { name: 'Reason' }), 'Stop');
    failNextReads();
    answer.resolve(null);
    await screen.findByText(/may be out of date/);
    await user.click(
      dialog.getByRole('button', { name: 'Freeze this account' }),
    );
    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
  });

  it.each([
    ['fail', () => problem(503, 'unavailable')],
    ['never answer', () => new Promise<Response>(() => undefined)],
  ])(
    'ADW-17 ADW-85 ADW-86 while the figures %s, freezes the account and says so before the freeze is read again',
    async (name, figures) => {
      server.use(http.get('*/api/admin/accounts/:userId/usage', figures));
      const writes = onWrite(ACCOUNT_FREEZE_WRITES, saved);
      const user = show();
      await screen.findByText('This account is not frozen.');
      holdNextFreezeReads();
      await changeFreeze(user, 'Freeze', 'Runaway spending');

      expect(
        await screen.findByText(
          'Saved to this account’s freeze as version 9: frozen.',
        ),
      ).toBeInTheDocument();
      expect(writes[0]?.body).toMatchObject({
        accountId: ACCOUNT_ID,
        frozen: true,
      });
      expect(freezeButton('Freeze')).toHaveAttribute('aria-disabled', 'true');
    },
  );

  it('ADW-21 ADW-85 a lost answer is sent again unchanged while the figures fail', async () => {
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(503, 'unavailable'),
      ),
    );
    const writes = onWrite(
      ACCOUNT_FREEZE_WRITES,
      () => HttpResponse.error(),
      saved,
    );
    const user = show();
    await screen.findByText('This account is not frozen.');
    await changeFreeze(user, 'Freeze', 'Runaway spending');
    await screen.findByText(/may or may not have been saved/);
    await waitFor(() => {
      expect(retryButton()).not.toHaveAttribute('aria-disabled', 'true');
    });
    await user.click(retryButton());

    await screen.findByText(/Saved to this account’s freeze/);
    expect(writes[1]).toEqual(writes[0]);
  });

  it('ADW-18 ADW-20 ADW-55 ADW-85 an account that another operator froze meanwhile is said to be frozen, and nothing is overwritten', async () => {
    const writes = onWrite(ACCOUNT_FREEZE_WRITES, () =>
      problem(409, 'freeze_revision_mismatch'),
    );
    const user = show();
    await screen.findByText('This account is not frozen.');
    nextFreeze = () => freezeRead({ accountFreeze: change(true, '1') });
    await changeFreeze(user, 'Freeze', 'Runaway spending');

    await screen.findByText(/Not saved to this account’s freeze/);
    expect(
      await screen.findByText('This account is frozen.'),
    ).toBeInTheDocument();
    expect(await findFreezeButton('Unfreeze')).toBeEnabled();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.body).toMatchObject({ expectedVersion: null });
  });

  it('ADW-85 ADW-22 "Refresh figures" reads the freeze again too', async () => {
    const user = await open();
    nextFreeze = () => freezeRead({ accountFreeze: change(true, '1') });
    await refresh(user);
    expect(
      await screen.findByText('This account is frozen.'),
    ).toBeInTheDocument();
  });

  it('ADW-35 ADW-85 shows the freeze and its change above the figures', async () => {
    await open();
    const freeze = screen.getByRole('region', { name: 'Freeze' });
    const figures = screen.getByRole('region', { name: 'Usage' });
    expect(
      freeze.compareDocumentPosition(figures) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('ADW-5 the figures go too once the read of the freeze is refused', async () => {
    onWrite(ACCOUNT_FREEZE_WRITES, saved);
    const user = await open();
    server.use(
      http.get('*/api/admin/accounts/:userId/usage/freeze', () =>
        problem(404, 'not_available'),
      ),
    );
    await changeFreeze(user, 'Freeze', 'Stop');
    expect(
      await screen.findByText('Usage is not available for this account.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Usage account/)).not.toBeInTheDocument();
    expect(form()).not.toBeInTheDocument();
  });

  it('ADW-55 ADW-85 offers the freeze once a first limit has made the account', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    nextUsage = () => (writes.length === 0 ? missingAccount() : usage());
    nextFreeze = () => (writes.length === 0 ? missingFreeze() : freezeRead());
    const user = await open();
    await submitDraft(user, '12');
    expect(await findFreezeButton('Freeze')).toBeInTheDocument();
  });
});
