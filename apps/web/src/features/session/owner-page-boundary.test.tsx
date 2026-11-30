import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  HydrationBoundary,
  QueryClient,
  dehydrate,
  useQueryClient,
} from '@tanstack/react-query';
import { makeFetchStub, markedResponse, playerTag, staffTag } from '@/src/test/web-owner-fixture';
import { AuthenticatedQueryProvider } from './authenticated-query-provider';
import { OwnerPageBoundary, OwnerShell } from './owner-page-boundary';

const KEY = ['private', 'projection'];

/** Server-seeded dehydrated state for a private projection (synthetic). */
function seededState(value: string) {
  const server = new QueryClient();
  server.setQueryData(KEY, value);
  return dehydrate(server);
}

/** Mount-effect canary: records that a private child (and its effect) ran. */
function Canary({ onMount }: { onMount: () => void }) {
  const client = useQueryClient();
  useEffect(() => {
    onMount();
  }, [onMount]);
  return <p>private: {String(client.getQueryData(KEY) ?? 'none')}</p>;
}

function Page({
  purpose,
  tag,
  onMount,
  value = 'seed-for-page',
}: {
  purpose: 'player' | 'staff';
  tag: string;
  onMount: () => void;
  value?: string;
}) {
  return (
    <OwnerPageBoundary purpose={purpose} tag={tag}>
      <HydrationBoundary state={seededState(value)}>
        <Canary onMount={onMount} />
      </HydrationBoundary>
    </OwnerPageBoundary>
  );
}

const NO_LOGOUT = { channel: 'test-no-logout', type: 'logout', flush: () => undefined };

let replace: ReturnType<typeof vi.fn>;
beforeEach(() => {
  replace = vi.fn();
  vi.spyOn(window.location, 'replace').mockImplementation(replace as never);
  vi.stubGlobal('fetch', makeFetchStub(() => markedResponse(null, { status: 503 })).stub);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OwnerPageBoundary', () => {
  it('renders children and hydrates the seed when purpose and tag match', async () => {
    const onMount = vi.fn();
    render(
      <AuthenticatedQueryProvider viewerId="v1" ownerTag={playerTag('a')}>
        <Page purpose="player" tag={playerTag('a')} onMount={onMount} />
      </AuthenticatedQueryProvider>,
    );
    await screen.findByText('private: seed-for-page');
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('cached page A under owner B: neutral, no child mount, no hydration, retire + navigate (negative)', async () => {
    const onMount = vi.fn();
    render(
      <AuthenticatedQueryProvider viewerId="v1" ownerTag={playerTag('b')}>
        <Page purpose="player" tag={playerTag('a')} onMount={onMount} />
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(onMount).not.toHaveBeenCalled();
    expect(screen.queryByText(/private:/)).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/no longer available|Checking/);
    expect(replace.mock.calls[0]![0]).not.toContain('seed-for-page');
  });

  it('mismatch retires the owner fence and clears its query client before any child can mount', async () => {
    const onMount = vi.fn();
    let client: QueryClient | null = null;
    function Spy() {
      client = useQueryClient();
      return null;
    }
    render(
      <AuthenticatedQueryProvider viewerId="v1" ownerTag={playerTag('b')}>
        <Spy />
        <Page purpose="player" tag={playerTag('a')} onMount={onMount} />
      </AuthenticatedQueryProvider>,
    );
    // Spy is itself a child of the shell, so it only exists while the owner was active; the
    // retire effect then hides everything.
    await waitFor(() => expect(replace).toHaveBeenCalled());
    await screen.findByText(/no longer available/);
    expect(onMount).not.toHaveBeenCalled();
    expect(client).not.toBeNull();
    expect(client!.getQueryData(KEY)).toBeUndefined();
  });

  it('staff-tagged page on a player owner never mounts and navigates to the player safe entry (negative)', async () => {
    const onMount = vi.fn();
    render(
      <AuthenticatedQueryProvider viewerId="v1" ownerTag={playerTag('a')}>
        <Page purpose="staff" tag={staffTag('b')} onMount={onMount} />
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(onMount).not.toHaveBeenCalled();
    expect(screen.queryByText(/private:/)).toBeNull();
    expect(replace.mock.calls[0]![0]).not.toBe('/control/enter');
  });

  it('player-tagged page on a staff owner never mounts and navigates to staff entry (negative)', async () => {
    const onMount = vi.fn();
    render(
      <OwnerShell purpose="staff" tag={staffTag('b')} logout={NO_LOGOUT}>
        <Page purpose="player" tag={playerTag('a')} onMount={onMount} />
      </OwnerShell>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/control/enter'));
    expect(onMount).not.toHaveBeenCalled();
    expect(screen.queryByText(/private:/)).toBeNull();
  });

  it('same purpose, different tag of the same purpose (staff A under staff B) refuses (negative)', async () => {
    const onMount = vi.fn();
    render(
      <OwnerShell purpose="staff" tag={staffTag('b')} logout={NO_LOGOUT}>
        <Page purpose="staff" tag={staffTag('c')} onMount={onMount} />
      </OwnerShell>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/control/enter'));
    expect(onMount).not.toHaveBeenCalled();
  });

  it('matching staff owner renders children', async () => {
    const onMount = vi.fn();
    render(
      <OwnerShell purpose="staff" tag={staffTag('b')} logout={NO_LOGOUT}>
        <Page purpose="staff" tag={staffTag('b')} onMount={onMount} />
      </OwnerShell>,
    );
    await screen.findByText('private: seed-for-page');
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });
});
