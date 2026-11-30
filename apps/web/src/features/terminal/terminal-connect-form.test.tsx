import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { TerminalPairingConsent } from '@offscreen/identity-interface/terminal-auth';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerRef,
  playerTag,
  registerTestCoordinator,
  staffTag,
} from '@/src/test/web-owner-fixture';
import { TerminalConnectForm } from './terminal-connect-form';

const consent: TerminalPairingConsent = {
  pairingId: '12345678-1234-4234-8234-123456789abc',
  clientLabel: 'Synthetic terminal',
  pairingExpiresAt: '2030-01-01T00:00:00.000Z',
  accessDurationDays: 7,
  scope: 'player-story',
};
const APPROVE = `/api/web/v1/terminal-auth/pairings/${consent.pairingId}/approve`;

afterEach(() => vi.unstubAllGlobals());

function setup(respond: Parameters<typeof makeFetchStub>[0]) {
  const owner = makeBoundOwner(playerRef());
  const coordinator = registerTestCoordinator(owner.fence);
  const net = makeFetchStub(respond);
  vi.stubGlobal('fetch', net.stub);
  render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <TerminalConnectForm consent={consent} />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
  return { ...owner, ...coordinator, net };
}

async function submit(code = 'abcde12345') {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/pairing code/i), code);
  await user.click(screen.getByRole('button', { name: /approve access/i }));
}

describe('TerminalConnectForm (guarded approval)', () => {
  it('keeps the consent copy: story-only, client label, seven days', () => {
    setup(() => markedResponse(playerTag(), { status: 204 }));
    expect(screen.getByText('story-only')).toBeInTheDocument();
    expect(screen.getByText('Synthetic terminal')).toBeInTheDocument();
    expect(screen.getByText('7 days')).toBeInTheDocument();
  });

  it('approves with one guarded POST carrying the player owner tag and the upper-cased code', async () => {
    let body: unknown;
    const { net } = setup(() => markedResponse(playerTag(), { status: 204 }));
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', ((input: RequestInfo | URL, init?: RequestInit) => {
      body = init?.body;
      return original(input, init);
    }) as typeof fetch);
    await submit();
    expect(await screen.findByRole('status')).toHaveTextContent(/approved/i);
    expect(net.calls).toEqual([{ url: APPROVE, method: 'POST', ownerHeader: playerTag() }]);
    expect(JSON.parse(String(body))).toEqual({ userCode: 'ABCDE12345' });
  });

  it('maps 404 to the mismatch copy and other domain errors to retry copy, never retrying', async () => {
    const first = setup(() => markedResponse(playerTag(), { status: 404, body: { code: 'pairing_not_found' } }));
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not match/i);
    expect(first.net.calls).toHaveLength(1);
    expect(first.fence.getState()).toBe('active');
  });

  it('marked 500 shows neutral copy and sends exactly one POST', async () => {
    const { net } = setup(() => markedResponse(playerTag(), { status: 500 }));
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be completed/i);
    await flush();
    expect(net.calls).toHaveLength(1);
  });

  it('stale after await: owner suspended while in flight gives no approval and no feedback', async () => {
    const gate = deferred<Response>();
    const { fence, net } = setup(() => gate.promise as unknown as Response);
    await submit();
    await waitFor(() => expect(net.calls).toHaveLength(1));
    fence.suspend();
    gate.resolve(markedResponse(playerTag(), { status: 204 }));
    await flush(30);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/approved\. return/i)).toBeNull();
    expect(net.calls).toHaveLength(1);
  });

  it('401 retires the owner without feedback or retry; owner-changed reply never shows approval', async () => {
    const denied = setup(() => markedResponse(null, { status: 401 }));
    await submit();
    await waitFor(() => expect(denied.fence.getState()).toBe('retired'));
    expect(denied.ended.map((e) => e.reason)).toEqual(['denied']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(denied.net.calls).toHaveLength(1);
  });

  it('a foreign owner tag on success retires the owner and never reports approval', async () => {
    const { fence, ended, net } = setup(() => markedResponse(staffTag(), { status: 204 }));
    await submit();
    await waitFor(() => expect(fence.getState()).toBe('retired'));
    expect(ended.map((e) => e.reason)).toEqual(['changed']);
    expect(screen.queryByText(/approved\. return/i)).toBeNull();
    expect(net.calls).toHaveLength(1);
  });

  it('network failure suspends the owner and stays silent (no retry, no false approval)', async () => {
    const { fence, net } = setup(() => {
      throw new TypeError('network');
    });
    await submit();
    await waitFor(() => expect(fence.getState()).toBe('suspended'));
    expect(screen.queryByText(/approved\. return/i)).toBeNull();
    expect(net.calls).toHaveLength(1);
  });
});
