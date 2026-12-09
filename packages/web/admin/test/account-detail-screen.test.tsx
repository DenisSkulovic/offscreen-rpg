import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDetailScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ACCOUNT_ID = '00000000-0000-4000-8000-000000000002';
const OBSERVED = '2026-01-02T00:00:00.000Z';
const SCRIPTED_LANE = '00000000-0000-4000-8000-00000000000a';
const LIVE_LANE = '00000000-0000-4000-8000-00000000000b';

type Lane = { laneId: string; transport: 'scripted' | 'live' };
const SCRIPTED: Lane = { laneId: SCRIPTED_LANE, transport: 'scripted' };
const LIVE: Lane = { laneId: LIVE_LANE, transport: 'live' };

const accountFacts = {
  accountId: ACCOUNT_ID,
  enabled: true,
  accountRevision: '1',
  observedAt: OBSERVED,
};

const withoutLane = (status: 'missing' | 'ambiguous') => ({
  status: 'accountWithoutLane',
  ...accountFacts,
  administrativeContext: { status },
});

const usage = (
  revision = '3',
  lane: Lane = SCRIPTED,
  accountId = ACCOUNT_ID,
) => ({
  status: 'account',
  ...accountFacts,
  accountId,
  ...lane,
  accountPolicy: { status: 'effective', revision, rules: [] },
  platformPolicy: { status: 'missing' },
  allowance: { status: 'missing' },
  lifetimeUsage: { settledMicrousd: '2000000', heldMicrousd: '500000' },
  administrativeContext: {
    status: 'present',
    mode: 'synthetic_only',
    revision: '1',
    unresolvedEffect: false,
    unacknowledgedHold: false,
    resumeRequired: false,
  },
  funding: 'unknown',
});

const problem = (status: number, code: string) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code },
    { status },
  );

type Write = { commandId: string; body: unknown };

let usageReads: number;
let writes: Write[];
/** What each usage read answers; the default is the scripted lane. */
let nextUsage: () =>
  | ReturnType<typeof usage>
  | ReturnType<typeof withoutLane>
  | { status: 'missingAccount' | 'ambiguousAccount'; observedAt: string };

beforeEach(() => {
  usageReads = 0;
  writes = [];
  nextUsage = () => usage(String(2 + usageReads));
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
        return answer!();
      },
    ),
  );
}

const saved = () =>
  HttpResponse.json({
    status: 'applied',
    actionId: ACCOUNT_ID,
    resultRevision: '9',
  });

function show(canSetAllowance = true) {
  render(
    <OwnerScope ownerTag={OWNER_TAG}>
      <AccountDetailScreen
        ownerTag={OWNER_TAG}
        targetUserId="u1"
        canSetAllowance={canSetAllowance}
      />
    </OwnerScope>,
  );
}

async function submit(amount: string) {
  const field = await screen.findByLabelText('New total allowance (USD)');
  await userEvent.clear(field);
  await userEvent.type(field, amount);
  await userEvent.click(screen.getByRole('button', { name: 'Set allowance' }));
}

describe('reading an account', () => {
  it('shows recorded figures without claiming an invoice or readiness', async () => {
    show();
    expect(
      await screen.findByText(
        'Administered: scripted lane (simulated amounts, not real provider expense).',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Recorded Usage expenditure in this lane'),
    ).toBeInTheDocument();
    expect(screen.getByText('Settled: $2.00')).toBeInTheDocument();
    expect(
      screen.getByText('No sponsored lifetime allowance is set.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Platform rules: no policy exists.')).toBeVisible();
    expect(
      screen.getByText(/does not mean spending can start/),
    ).toBeInTheDocument();
  });

  it.each([
    ['missingAccount', 'This user has no Usage account.'],
    ['ambiguousAccount', /more than one Usage account/],
  ])('shows %s without a form', async (status, text) => {
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        HttpResponse.json({ status, observedAt: OBSERVED }),
      ),
    );
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it.each([
    ['missing', /no supplier lane to administer/],
    ['ambiguous', /More than one supplier lane/],
  ] as const)(
    'with a %s lane shows the account but no money and no editor',
    async (status, text) => {
      nextUsage = () => withoutLane(status);
      show();
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.getByText(/Usage account/)).toBeInTheDocument();
      expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
      expect(screen.queryByText(/no policy exists/)).not.toBeInTheDocument();
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    },
  );

  it('keeps "not available" and "unavailable" apart, and offers no form for either', async () => {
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
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh figures' }),
    );
    expect(
      await screen.findByText('Usage could not be read right now.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('offers no form without an allowance grant and reads once', async () => {
    show(false);
    await screen.findByText('The account is enabled.');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(usageReads).toBe(1);
  });
});

describe('setting the allowance', () => {
  const failNextReads = () =>
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        problem(503, 'unavailable'),
      ),
    );
  const refresh = () =>
    userEvent.click(screen.getByRole('button', { name: 'Refresh figures' }));

  it('marks old figures and starts no change after a failed refresh', async () => {
    onWrite(saved);
    show();
    await userEvent.type(
      await screen.findByLabelText('New total allowance (USD)'),
      '12',
    );
    failNextReads();
    await refresh();

    expect(await screen.findByText(/may be out of date/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Set allowance' }),
    ).toBeDisabled();
    expect(writes).toHaveLength(0);
  });

  it('keeps the unconfirmed change retryable when the figures cannot be read', async () => {
    onWrite(() => problem(503, 'outcome_unknown'), saved);
    show();
    await submit('12');
    failNextReads();
    await refresh();
    await screen.findByText(/may be out of date/);

    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the same change' }),
    );
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual(writes[0]);
  });

  it('sends the exact lane, amount and revision, then reads the figures again', async () => {
    onWrite(saved);
    show();
    await submit('12.000001');
    expect(
      await screen.findByText(
        'Saved to the scripted lane as policy revision 9.',
      ),
    ).toBeInTheDocument();
    expect(writes[0]!.body).toEqual({
      laneId: SCRIPTED_LANE,
      accountId: ACCOUNT_ID,
      expectedRevision: '3',
      limitMicrousd: '12000001',
      reason: 'Local development allowance change',
    });
    expect(usageReads).toBe(2);
  });

  it('asks for confirmation below settled and held amounts', async () => {
    onWrite(saved);
    show();
    await submit('1');
    expect(writes).toHaveLength(0);
    expect(screen.getByText(/-\$1\.50/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Set allowance' }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
  });

  it.each([
    ['a lost response', () => HttpResponse.error()],
    ['an unknown outcome', () => problem(503, 'outcome_unknown')],
    ['refused access', () => problem(404, 'not_available')],
    ['an unreadable success', () => HttpResponse.json({ status: 'applied' })],
  ])(
    'after %s retries only on request, with the same command',
    async (_name, failure) => {
      onWrite(failure, saved);
      show();
      await submit('10');
      const retry = await screen.findByRole('button', {
        name: 'Retry the same change',
      });
      expect(screen.getByLabelText('New total allowance (USD)')).toBeDisabled();
      expect(
        screen.getByRole('button', { name: 'Set allowance' }),
      ).toBeDisabled();
      expect(writes).toHaveLength(1);

      await userEvent.click(retry);
      await screen.findByText(
        'Saved to the scripted lane as policy revision 9.',
      );
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
    },
  );

  it('after a stale revision refreshes and waits for a new submit with a new ID', async () => {
    onWrite(() => problem(409, 'allowance_revision_mismatch'), saved);
    show();
    await submit('10');
    expect(
      await screen.findByText(/policy changed after you read it/),
    ).toBeInTheDocument();
    await waitFor(() => expect(usageReads).toBe(2));
    expect(writes).toHaveLength(1);

    await userEvent.click(
      screen.getByRole('button', { name: 'Set allowance' }),
    );
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.commandId).not.toBe(writes[0]!.commandId);
    expect(writes[1]!.body).toMatchObject({ expectedRevision: '4' });
  });

  it('a refresh that shows another lane empties the draft; the next change names that lane', async () => {
    onWrite(saved);
    show();
    const field = await screen.findByLabelText('New total allowance (USD)');
    await userEvent.type(field, '12');
    nextUsage = () => usage('1', LIVE);
    await refresh();
    await screen.findByText(/For the live lane/);
    expect(screen.getByLabelText('New total allowance (USD)')).toHaveValue('');
    expect(writes).toHaveLength(0);

    await submit('5');
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toMatchObject({
      laneId: LIVE_LANE,
      expectedRevision: '1',
    });
    expect(
      await screen.findByText('Saved to the live lane as policy revision 9.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['another lane', () => usage('1', LIVE)],
    ['no lane', () => withoutLane('ambiguous')],
  ])(
    'an unconfirmed change survives a refresh showing %s and retries its own lane',
    async (_name, next) => {
      onWrite(() => problem(503, 'outcome_unknown'), saved);
      show();
      await submit('12');
      await screen.findByText(
        /change to the scripted lane may or may not have been saved/,
      );
      nextUsage = next;
      await refresh();
      await waitFor(() => expect(usageReads).toBe(2));

      await userEvent.click(
        screen.getByRole('button', { name: 'Retry the same change' }),
      );
      await waitFor(() => expect(writes).toHaveLength(2));
      expect(writes[1]).toEqual(writes[0]);
      expect(writes[1]!.body).toMatchObject({ laneId: SCRIPTED_LANE });
      expect(
        await screen.findByText(
          'Saved to the scripted lane as policy revision 9.',
        ),
      ).toBeInTheDocument();
    },
  );

  it('a refresh that shows another account on the same lane starts an empty draft and writes nothing', async () => {
    onWrite(saved);
    show();
    await userEvent.type(
      await screen.findByLabelText('New total allowance (USD)'),
      '12',
    );
    nextUsage = () => usage('1', SCRIPTED, OTHER_ACCOUNT_ID);
    await refresh();
    await waitFor(() => expect(usageReads).toBe(2));
    expect(
      await screen.findByLabelText('New total allowance (USD)'),
    ).toHaveValue('');
    expect(writes).toHaveLength(0);
  });

  it.each([
    ['another account', () => usage('1', SCRIPTED, OTHER_ACCOUNT_ID)],
    [
      'no single account',
      () => ({ status: 'missingAccount' as const, observedAt: OBSERVED }),
    ],
    [
      'ambiguous accounts',
      () => ({ status: 'ambiguousAccount' as const, observedAt: OBSERVED }),
    ],
  ])(
    'an unconfirmed change and its retry disappear when a refresh shows %s',
    async (_name, next) => {
      onWrite(() => problem(503, 'outcome_unknown'));
      show();
      await submit('12');
      await screen.findByText(/may or may not have been saved/);
      nextUsage = next;
      await refresh();
      await waitFor(() => expect(usageReads).toBe(2));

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

  it('names the lane a refused change was sent to', async () => {
    onWrite(() => problem(409, 'allowance_unavailable'));
    show();
    await submit('10');
    expect(
      await screen.findByText(
        /^Not saved to the scripted lane: the allowance cannot be changed/,
      ),
    ).toBeInTheDocument();
  });

  it('removes the page, receipt and retry when the session changed', async () => {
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
