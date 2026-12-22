import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDetailScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ACCOUNT_ID = '00000000-0000-4000-8000-000000000002';
const OBSERVED = '2026-01-02T00:00:00.000Z';

type Mode = 'scripted' | 'live';

const limit = (
  payer: 'account' | 'platform',
  window: 'lifetime' | 'day',
  version: string,
) => ({
  payer,
  scope: { source: null, provider: null, item: null },
  window,
  durationMinutes: null,
  periodStart: null,
  periodEnd: null,
  limitMicrousd: '10000000',
  version,
  countedMicrousd: '2500000',
  settledMicrousd: '2000000',
  heldMicrousd: '500000',
  remainingMicrousd: '7500000',
});

/** One mode's figures; `accountVersion` null means the account lifetime limit is not set. */
const modeUsage = (accountVersion: string | null) => ({
  limits: [
    ...(accountVersion === null
      ? []
      : [limit('account', 'lifetime', accountVersion)]),
    limit('platform', 'lifetime', '1'),
    limit('platform', 'day', '1'),
  ],
  provisionalMicrousd: '0',
  spending: {
    scopes: [
      {
        scope: { source: 'language-model', provider: null, item: null },
        settledMicrousd: '2000000',
        heldMicrousd: '0',
      },
    ],
    next: null,
  },
});

interface UsageShape {
  /** The account lifetime limit's version in each mode; null when it is not set. */
  scripted?: string | null;
  live?: string | null;
  accountId?: string;
}

const change = (frozen: boolean, version: string) => ({
  frozen,
  version,
  operatorId: 'operator-1',
  reason: 'Runaway spending',
  changedAt: OBSERVED,
});

interface Frozen {
  accountFreeze?: ReturnType<typeof change> | null;
  platformFreeze?: ReturnType<typeof change> | null;
}

const usage = ({
  scripted = '3',
  live = '7',
  accountId = ACCOUNT_ID,
  accountFreeze = null,
  platformFreeze = null,
}: UsageShape & Frozen = {}) => ({
  status: 'account' as const,
  accountId,
  accountFreeze,
  platformFreeze,
  observedAt: OBSERVED,
  modes: { scripted: modeUsage(scripted), live: modeUsage(live) },
});

const missingAccount = () => ({
  status: 'missingAccount' as const,
  platformFreeze: null,
  observedAt: OBSERVED,
});

// The API's problem body (API-41, API-42) always carries its request id.
const problem = (status: number, code: string) =>
  HttpResponse.json(
    {
      type: 'about:blank',
      title: 'Refused',
      status,
      code,
      requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
    },
    { status },
  );

interface Write {
  commandId: string;
  body: unknown;
}

let usageReads: number;
let writes: Write[];
/** What each usage read answers; by default the scripted account limit's version grows with each read. */
let nextUsage: () =>
  ReturnType<typeof usage> | ReturnType<typeof missingAccount>;

beforeEach(() => {
  usageReads = 0;
  writes = [];
  nextUsage = () => usage({ scripted: String(2 + usageReads) });
  server.use(
    http.get('*/api/admin/accounts/:userId', () =>
      HttpResponse.json({
        userId: 'u1',
        name: 'Ada',
        createdAt: OBSERVED,
        observedAt: OBSERVED,
      }),
    ),
    http.get('*/api/admin/accounts/:userId/usage', () => {
      usageReads += 1;
      return HttpResponse.json(nextUsage());
    }),
  );
});

/** Answers each write with the next response; the last one repeats. */
function onWrite(...answers: (() => Response)[]) {
  server.use(
    http.put(
      '*/api/admin/accounts/:userId/usage/allowance/:commandId',
      async ({ params, request }) => {
        writes.push({
          commandId: String(params.commandId),
          body: await request.json(),
        });
        const answer = answers[Math.min(writes.length, answers.length) - 1];
        if (!answer) {
          throw new Error('onWrite needs an answer');
        }
        return answer();
      },
    ),
  );
}

const saved = () => HttpResponse.json({ status: 'applied', version: '9' });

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
}

const amountField = () => screen.findByLabelText('New lifetime limit (USD)');

async function chooseMode(mode: Mode) {
  await userEvent.click(
    await screen.findByRole('radio', {
      name: mode === 'scripted' ? 'Scripted' : 'Live',
    }),
  );
}

const REASON = 'Raise the limit for a test';

async function submit(amount: string) {
  const field = await amountField();
  await userEvent.clear(field);
  await userEvent.type(field, amount);
  const reason = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Reason',
  });
  if (reason.value === '') {
    await userEvent.type(reason, REASON);
  }
  await userEvent.click(screen.getByRole('button', { name: 'Set limit' }));
}

const refresh = () =>
  userEvent.click(screen.getByRole('button', { name: 'Refresh figures' }));

const modeSection = (mode: Mode) =>
  screen.findByRole('region', {
    name:
      mode === 'scripted'
        ? 'Scripted mode (simulated amounts, not real money)'
        : 'Live mode (real provider expense)',
  });

describe('reading an account', () => {
  it('ADW-6 shows each mode separately with its limits and settled cost', async () => {
    show();
    const scripted = await modeSection('scripted');
    const live = await modeSection('live');

    const accountRow = within(live).getByRole('row', {
      name: /^Account lifetime/,
    });
    for (const cell of [
      'Account lifetime',
      'version 7',
      '$10.00',
      '$2.50',
      '$2.00',
      '$0.50',
      '$7.50',
    ]) {
      expect(within(accountRow).getByText(cell)).toBeInTheDocument();
    }
    expect(
      within(scripted).getByRole('row', { name: /^Account lifetime/ }),
    ).toHaveTextContent('version 3');
    expect(
      within(scripted).getByRole('row', { name: /^Platform day/ }),
    ).toBeInTheDocument();
    expect(
      within(live).getByText(
        'kind of usage language-model: settled $2.00, held $0.00',
      ),
    ).toBeInTheDocument();
    expect(
      within(scripted).getByText(/Not a supplier invoice/),
    ).toBeInTheDocument();
  });

  it('ADW-7 keeps negative headroom negative', async () => {
    nextUsage = () => {
      const read = usage();
      const accountLimit = read.modes.live.limits[0];
      if (accountLimit) {
        accountLimit.remainingMicrousd = '-1500000';
      }
      return read;
    };
    show();
    const live = await modeSection('live');
    expect(
      within(live).getByRole('row', { name: /^Account lifetime/ }),
    ).toHaveTextContent('-$1.50');
  });

  it('ADW-8 shows a limit that is not set as not set, never as zero', async () => {
    nextUsage = () => usage({ live: null });
    show();
    const live = await modeSection('live');
    const row = within(live).getByRole('row', { name: /^Account lifetime/ });
    expect(row).toHaveTextContent('Not set');
    expect(row).not.toHaveTextContent('$');
  });

  it('ADW-8 shows a mode without limits as such', async () => {
    nextUsage = () => {
      const read = usage();
      read.modes.live = {
        limits: [],
        provisionalMicrousd: '0',
        spending: { scopes: [], next: null },
      };
      return read;
    };
    show();
    const live = await modeSection('live');
    expect(
      within(live).getByText('No limits are set in this mode.'),
    ).toBeInTheDocument();
    expect(within(live).queryByRole('table')).not.toBeInTheDocument();
    expect(
      within(live).getByText('No spending is recorded.'),
    ).toBeInTheDocument();
  });

  it('ADW-8 ADW-18 shows a missing account with no figure and gives it a first allowance', async () => {
    nextUsage = missingAccount;
    onWrite(saved);
    show();
    expect(
      await screen.findByText('This user has no Usage account.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    await submit('12');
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
    nextUsage = () => (writes.length === 0 ? missingAccount() : usage());
    onWrite(saved);
    show();
    await submit('12');
    await screen.findByText(/Saved to the scripted mode/);
    await screen.findByRole('region', {
      name: 'Live mode (real provider expense)',
    });
    expect(screen.getByText(/Saved to the scripted mode/)).toBeInTheDocument();
    expect(await amountField()).toHaveValue('');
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
    await modeSection('live');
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
    show();
    expect(
      await screen.findByText('Usage is not available for this account.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();

    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(503, 'unavailable'),
      ),
    );
    await refresh();
    expect(
      await screen.findByText('Usage could not be read right now.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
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
    show();
    await screen.findByText('The account summary could not be read right now.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
  });

  it('ADW-11 ADW-29 offers no form without an allowance grant and reads once', async () => {
    show(false);
    await screen.findByText(/Usage account/);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(usageReads).toBe(1);
  });
});

describe('setting a lifetime limit', () => {
  const failNextReads = () => {
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(503, 'unavailable'),
      ),
    );
  };

  it('ADW-10 ADW-17 marks old figures with their local read time and starts no change after a failed refresh', async () => {
    onWrite(saved);
    show();
    await userEvent.type(await amountField(), '12');
    failNextReads();
    await refresh();

    const label = await screen.findByText(/may be out of date/);
    const readAt = label.querySelector('time');
    expect(readAt).toHaveAttribute('datetime', OBSERVED);
    expect(readAt).toHaveTextContent(
      new Date(OBSERVED).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'long',
      }),
    );
    expect(label).not.toHaveTextContent(OBSERVED);
    expect(screen.getByRole('button', { name: 'Set limit' })).toBeDisabled();
    expect(writes).toHaveLength(0);
  });

  it('ADW-12 ADW-18 ADW-19 sends the mode, account, version just read, exact amount and reason, then reads again', async () => {
    onWrite(saved);
    show();
    expect(
      await screen.findByText(
        "Sets the scripted mode's account lifetime limit (simulated amounts, not real money).",
      ),
    ).toBeInTheDocument();
    await submit('12.000001');
    expect(
      await screen.findByText('Saved to the scripted mode as version 9.'),
    ).toBeInTheDocument();
    expect(writes[0]?.body).toEqual({
      mode: 'scripted',
      accountId: ACCOUNT_ID,
      expectedVersion: '3',
      limitMicrousd: '12000001',
      reason: REASON,
    });
    expect(usageReads).toBe(2);
  });

  it('ADW-12 changes the chosen mode only, sending no version when its account limit is not set', async () => {
    onWrite(saved);
    nextUsage = () => usage({ live: null });
    show();
    await chooseMode('live');
    expect(
      screen.getByText(
        "Sets the live mode's account lifetime limit (real provider expense).",
      ),
    ).toBeInTheDocument();
    await submit('5');
    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
    expect(writes[0]?.body).toMatchObject({
      mode: 'live',
      expectedVersion: null,
      limitMicrousd: '5000000',
    });
    expect(
      await screen.findByText('Saved to the live mode as version 9.'),
    ).toBeInTheDocument();
  });

  it('ADW-18 gives every new change a new ID and the version just read', async () => {
    onWrite(saved);
    show();
    await submit('10');
    await screen.findByText(/Saved to the scripted mode/);
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
    await submit('11');
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]?.commandId).not.toBe(writes[0]?.commandId);
    expect(writes[1]?.body).toMatchObject({ expectedVersion: '4' });
  });

  it('ADW-15 asks for confirmation below what the limit already counts', async () => {
    onWrite(saved);
    show();
    await submit('1');
    expect(writes).toHaveLength(0);
    expect(screen.getByText(/-\$1\.50/)).toHaveTextContent('not a reservation');
    await userEvent.click(
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Set limit' }));
    await waitFor(() => {
      expect(writes).toHaveLength(1);
    });
  });

  it.each([
    ['a lost response', () => HttpResponse.error()],
    ['an unknown outcome', () => problem(503, 'outcome_unknown')],
    ['an unreadable success', () => HttpResponse.json({ status: 'applied' })],
  ])(
    'ADW-21 ADW-28 after %s retries only on request, with the identical frozen command',
    async (name, failure) => {
      onWrite(failure, saved);
      show();
      await submit('10');
      expect(
        await screen.findByText(
          'Not confirmed: the change to the scripted mode may or may not have been saved.',
        ),
      ).toBeInTheDocument();
      const retry = screen.getByRole('button', {
        name: 'Retry the same change',
      });
      expect(await amountField()).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Set limit' })).toBeDisabled();
      expect(writes).toHaveLength(1);

      await userEvent.click(retry);
      await screen.findByText('Saved to the scripted mode as version 9.');
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
    },
  );

  it.each([
    [503, 'unavailable', /could not be changed right now/],
    [404, 'not_available', /cannot be changed under your current grants/],
  ])(
    'ADW-20 %s %s is "not saved", followed by a fresh read',
    async (status, code, text) => {
      onWrite(() => problem(status, code));
      show();
      await submit('10');
      expect(await screen.findByText(text)).toHaveTextContent(
        /^Not saved to the scripted mode: /,
      );
      await waitFor(() => {
        expect(usageReads).toBe(2);
      });
      expect(
        screen.queryByRole('button', { name: 'Retry the same change' }),
      ).not.toBeInTheDocument();
      expect(writes).toHaveLength(1);
    },
  );

  it('ADW-14 the reason starts empty and is required', async () => {
    show();
    const reason = await screen.findByRole('textbox', { name: 'Reason' });
    expect(reason).toHaveValue('');
    expect(reason).toBeRequired();
    await userEvent.type(await amountField(), '12');
    expect(screen.getByRole('button', { name: 'Set limit' })).toBeDisabled();
    await userEvent.type(reason, '   ');
    expect(screen.getByText('Enter a reason.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set limit' })).toBeDisabled();
  });

  it.each([
    ['saved', saved, 'status', /^Saved to the scripted mode/],
    [
      'refused',
      () => problem(409, 'allowance_revision_mismatch'),
      'alert',
      /^Not saved to the scripted mode/,
    ],
    [
      'unknown',
      () => problem(503, 'outcome_unknown'),
      'alert',
      /may or may not have been saved/,
    ],
  ] as const)(
    'ADW-24 ADW-27 moves focus to a %s outcome when it arrives and announces it',
    async (name, answer, role, text) => {
      onWrite(answer);
      show();
      await submit('10');
      const outcome = (await screen.findByText(text)).closest(
        '[tabindex="-1"]',
      );
      expect(outcome).not.toBeNull();
      expect(outcome?.closest(`[role="${role}"]`)).not.toBeNull();
      await waitFor(() => {
        expect(outcome).toHaveFocus();
      });
    },
  );

  it.todo(
    "ADW-25 shows each feature with its holding, limit, today's use and last change",
  );
  it.todo(
    'ADW-26 grants, revokes or limits a feature with a reason and an honest outcome',
  );

  it('ADW-23 warns before leaving while an unconfirmed change waits for its retry', async () => {
    onWrite(() => problem(503, 'outcome_unknown'));
    show();
    await submit('10');
    await screen.findByText(/may or may not have been saved/);
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it.each([
    [400, 'invalid_request', /the server rejected the request as invalid/],
    [409, 'allowance_revision_mismatch', /limit changed after you read it/],
    [
      409,
      'allowance_command_conflict',
      /already belongs to a different change/,
    ],
    [409, 'allowance_unavailable', /cannot be changed as submitted/],
  ])(
    'ADW-20 %s %s is "not saved" for the mode it was sent to, followed by a fresh read',
    async (status, code, text) => {
      onWrite(() => problem(status, code));
      show();
      await chooseMode('live');
      await submit('10');
      const refusal = await screen.findByText(text);
      expect(refusal).toHaveTextContent(/^Not saved to the live mode: /);
      await waitFor(() => {
        expect(usageReads).toBe(2);
      });
      expect(
        screen.queryByRole('button', { name: 'Retry the same change' }),
      ).not.toBeInTheDocument();
      expect(writes).toHaveLength(1);
    },
  );

  it('ADW-21 a lost response is not confirmed and offers the identical retry', async () => {
    onWrite(() => HttpResponse.error());
    show();
    await submit('10');
    await screen.findByText(/may or may not have been saved/);
    expect(
      screen.getByRole('button', { name: 'Retry the same change' }),
    ).toBeInTheDocument();
  });

  it('ADW-19 shows a sameCommand receipt as already saved to the mode', async () => {
    onWrite(() => HttpResponse.json({ status: 'sameCommand', version: '9' }));
    show();
    await submit('10');
    expect(
      await screen.findByText(
        /Already saved to the scripted mode as version 9/,
      ),
    ).toBeInTheDocument();
  });

  it('ADW-18 ADW-20 after a stale version refreshes and waits for a new submit with a new ID and the new version', async () => {
    onWrite(() => problem(409, 'allowance_revision_mismatch'), saved);
    show();
    await submit('10');
    await screen.findByText(/limit changed after you read it/);
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
    expect(writes).toHaveLength(1);

    await submit('10');
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]?.commandId).not.toBe(writes[0]?.commandId);
    expect(writes[1]?.body).toMatchObject({ expectedVersion: '4' });
  });

  it("ADW-22 a refresh that shows another version of the chosen mode's limit empties the draft and its confirmation", async () => {
    show();
    await userEvent.type(await amountField(), '1');
    await userEvent.click(
      screen.getByRole('checkbox', { name: /Those amounts remain owed/ }),
    );
    await refresh();
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
    await waitFor(async () => expect(await amountField()).toHaveValue(''));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it("ADW-22 a refresh that changes only the other mode's limit keeps the draft", async () => {
    nextUsage = () => usage({ live: String(7 + usageReads) });
    show();
    await userEvent.type(await amountField(), '12');
    await refresh();
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
    expect(await amountField()).toHaveValue('12');
  });

  it('ADW-22 an unconfirmed change survives a refresh with a new version and retries its own mode', async () => {
    onWrite(() => problem(503, 'outcome_unknown'), saved);
    show();
    await chooseMode('live');
    await submit('12');
    await screen.findByText(
      /change to the live mode may or may not have been saved/,
    );
    nextUsage = () => usage({ live: '8' });
    await refresh();
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the same change' }),
    );
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[1]?.body).toMatchObject({
      mode: 'live',
      expectedVersion: '7',
    });
    expect(
      await screen.findByText('Saved to the live mode as version 9.'),
    ).toBeInTheDocument();
  });

  it('ADW-21 keeps the unconfirmed change retryable when the figures cannot be read', async () => {
    onWrite(() => problem(503, 'outcome_unknown'), saved);
    show();
    await submit('12');
    failNextReads();
    await refresh();
    await screen.findByText(/may be out of date/);

    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the same change' }),
    );
    await waitFor(() => {
      expect(writes).toHaveLength(2);
    });
    expect(writes[1]).toEqual(writes[0]);
  });

  it('ADW-22 a refresh that shows another account starts an empty draft and writes nothing', async () => {
    onWrite(saved);
    show();
    await userEvent.type(await amountField(), '12');
    nextUsage = () => usage({ scripted: '3', accountId: OTHER_ACCOUNT_ID });
    await refresh();
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
    await waitFor(async () => expect(await amountField()).toHaveValue(''));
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
      onWrite(() => problem(503, 'outcome_unknown'));
      show();
      await submit('12');
      await screen.findByText(/may or may not have been saved/);
      nextUsage = next;
      await refresh();
      await waitFor(() => {
        expect(usageReads).toBe(2);
      });

      await waitFor(() =>
        expect(
          screen.queryByText(/may or may not have been saved/),
        ).not.toBeInTheDocument(),
      );
      expect(
        screen.queryByRole('button', { name: 'Retry the same change' }),
      ).not.toBeInTheDocument();
      expect(writes).toHaveLength(1);
    },
  );

  it('AW-17 removes the page, receipt and retry when the session changed', async () => {
    onWrite(() => problem(409, 'web_owner_changed'));
    show();
    await submit('10');
    expect(
      await screen.findByText(/Your session needs refreshing/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Usage account/)).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });
});

/** Answers each freeze write with the next response; the last one repeats. */
function onFreeze(...answers: (() => Response)[]) {
  server.use(
    http.put(
      '*/api/admin/accounts/:userId/usage/freeze/:commandId',
      async ({ params, request }) => {
        writes.push({
          commandId: String(params.commandId),
          body: await request.json(),
        });
        const answer = answers[Math.min(writes.length, answers.length) - 1];
        if (!answer) {
          throw new Error('onFreeze needs an answer');
        }
        return answer();
      },
    ),
  );
}

const freezeRegion = () => screen.findByRole('region', { name: 'Freeze' });

async function changeFreeze(action: 'Freeze' | 'Unfreeze', reason: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: `${action} spending` }),
  );
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: action });
  expect(confirm).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText('Reason'), reason);
  await userEvent.click(confirm);
}

describe('freezing an account', () => {
  it('ADW-35 ADW-36 freezes with a reason and the version just read', async () => {
    onFreeze(() => HttpResponse.json({ status: 'applied', version: '1' }));
    show();
    const region = await freezeRegion();
    expect(region).toHaveTextContent('This account is not frozen.');
    expect(region).toHaveTextContent('No freeze was ever recorded.');
    await changeFreeze('Freeze', 'Runaway spending');
    await screen.findByText(/Saved to this account’s freeze as version 1/);
    expect(writes[0]?.body).toEqual({
      accountId: ACCOUNT_ID,
      frozen: true,
      expectedVersion: null,
      reason: 'Runaway spending',
    });
    await waitFor(() => {
      expect(usageReads).toBe(2);
    });
  });

  it('ADW-35 shows who froze it, why, and offers to unfreeze', async () => {
    nextUsage = () =>
      usage({
        accountFreeze: change(true, '4'),
        platformFreeze: change(true, '2'),
      });
    onFreeze(() => HttpResponse.json({ status: 'applied', version: '5' }));
    show();
    const region = await freezeRegion();
    expect(region).toHaveTextContent('This account is frozen.');
    expect(region).toHaveTextContent('The whole platform is frozen.');
    expect(region).toHaveTextContent('operator-1');
    expect(region).toHaveTextContent('Runaway spending');
    await changeFreeze('Unfreeze', 'Fixed');
    await waitFor(() => {
      expect(writes[0]?.body).toMatchObject({
        frozen: false,
        expectedVersion: '4',
      });
    });
  });

  it.each([
    [null, /New provider calls are allowed again, within the allowance/],
    [change(true, '2'), /the whole platform is.*until that is unfrozen too/],
  ])(
    'ADW-35 the unfreeze dialog promises calls only when the platform is not frozen',
    async (platformFreeze, words) => {
      nextUsage = () =>
        usage({ accountFreeze: change(true, '4'), platformFreeze });
      show();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Unfreeze spending' }),
      );
      expect(await screen.findByRole('dialog')).toHaveTextContent(words);
    },
  );

  it('ADW-35 offers no freeze button without the grant', async () => {
    show(false);
    const region = await freezeRegion();
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });

  it('ADW-36 says a refused change was not saved and an unknown one may have been', async () => {
    onFreeze(
      () => problem(409, 'freeze_revision_mismatch'),
      () => problem(503, 'outcome_unknown'),
      () => HttpResponse.json({ status: 'sameCommand', version: '1' }),
    );
    show();
    await changeFreeze('Freeze', 'First');
    await screen.findByText(/Not saved to this account’s freeze/);
    await changeFreeze('Freeze', 'Second');
    await screen.findByText(/may or may not have been saved/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the same change' }),
    );
    await screen.findByText(/Already saved to this account’s freeze/);
    expect(writes[2]).toEqual(writes[1]);
  });
});
