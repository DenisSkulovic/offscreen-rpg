import { OwnerScope } from '@offscreen/authn-web';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountDetailScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
const OBSERVED = '2026-01-02T00:00:00.000Z';

const usage = (revision = '3') => ({
  status: 'account',
  accountId: ACCOUNT_ID,
  enabled: true,
  accountRevision: '1',
  observedAt: OBSERVED,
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
  transport: 'unknown',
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

beforeEach(() => {
  usageReads = 0;
  writes = [];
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
      return HttpResponse.json(usage(String(2 + usageReads)));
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
        'Recorded Usage expenditure (transport attribution unavailable)',
      ),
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

  it('sends the exact amount and revision, then reads the figures again', async () => {
    onWrite(saved);
    show();
    await submit('12.000001');
    expect(
      await screen.findByText('Saved as policy revision 9.'),
    ).toBeInTheDocument();
    expect(writes[0]!.body).toEqual({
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
      await screen.findByText('Saved as policy revision 9.');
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
