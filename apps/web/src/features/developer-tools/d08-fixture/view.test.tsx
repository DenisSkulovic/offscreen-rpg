import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthenticatedQueryProvider } from '@/src/features/session/authenticated-query-provider';
import { OwnerPageBoundary } from '@/src/features/session/owner-page-boundary';
import { deferred, playerTag } from '@/src/test/web-owner-fixture';
import { useWebOwnerFence, type OwnerFence } from '@/src/shared/api/web-owner';
import { D08FixtureView, type D08Initial } from './view';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));

const TAG = playerTag('a');
const ALPHA_INIT: D08Initial = {
  kind: 'ok',
  dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
};
const BETA_INIT: D08Initial = {
  kind: 'ok',
  dto: { fixtureId: 'beta', label: 'Beta fixture' },
};

function d08(
  status: number,
  body: string,
  tag: string | null = null,
): Response {
  const headers = new Headers({
    'x-offscreen-web-protocol': '1',
    'content-type': 'application/json; charset=utf-8',
  });
  if (tag !== null) headers.set('x-offscreen-owner', tag);
  return new Response(body, { status, headers });
}

type Call = { url: string; init: RequestInit };
function stubFetch(
  impl: (call: Call, n: number) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(impl({ url, init }, calls.length - 1));
    }),
  );
  return calls;
}

let probed: OwnerFence | null = null;
function Probe() {
  probed = useWebOwnerFence();
  return null;
}

function mount(
  ownerTag = TAG,
  pageTag = TAG,
  initial: [D08Initial, D08Initial] = [ALPHA_INIT, BETA_INIT],
) {
  return render(
    <AuthenticatedQueryProvider viewerId="v1" ownerTag={ownerTag}>
      <OwnerPageBoundary purpose="player" tag={pageTag}>
        <Probe />
        <D08FixtureView initialAlpha={initial[0]} initialBeta={initial[1]} />
      </OwnerPageBoundary>
    </AuthenticatedQueryProvider>,
  );
}

let replace: ReturnType<typeof vi.fn>;
beforeEach(() => {
  refresh.mockReset();
  probed = null;
  replace = vi.fn();
  vi.spyOn(window.location, 'replace').mockImplementation(replace as never);
  stubFetch(() => d08(503, '{"code":"web_unavailable"}'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D08FixtureView', () => {
  it('shows the server-admitted state and makes no request until an explicit action', async () => {
    const calls = stubFetch(() => d08(200, '{}', TAG));
    mount();
    expect(await screen.findByText('Alpha fixture')).toBeTruthy();
    expect(screen.getByText('Beta fixture')).toBeTruthy();
    expect(screen.getByText('Not requested')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('renders the static neutral marker for a neutral 404 initial state', async () => {
    mount(TAG, TAG, [{ kind: 'neutral' }, { kind: 'neutral' }]);
    expect((await screen.findAllByText('Not available')).length).toBe(2);
  });

  it('reads alpha and computes 4 + 9 through the capture-bound transport', async () => {
    const calls = stubFetch(({ url }) =>
      url.endsWith('/compute')
        ? d08(200, '{"sum":13}', TAG)
        : d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', TAG),
    );
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Read alpha' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Read alpha',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compute 4 + 9' }));
    expect(await screen.findByText('Sum 13')).toBeTruthy();
    expect(calls.map((c) => [c.url, c.init.method])).toEqual([
      ['/api/application/v1/fixtures/alpha', 'GET'],
      ['/api/application/v1/fixtures/compute', 'POST'],
    ]);
    expect(calls[1]!.init.body).toBe('{"left":4,"right":9}');
    expect(new Headers(calls[1]!.init.headers).get('x-offscreen-owner')).toBe(
      TAG,
    );
  });

  it('disables every action while one request is pending and never overlaps', async () => {
    const gate = deferred<Response>();
    const calls = stubFetch(() => gate.promise);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Read beta' }));
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Read alpha',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Read alpha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compute 4 + 9' }));
    expect(calls).toHaveLength(1);
    await act(async () => {
      gate.resolve(
        d08(200, '{"fixtureId":"beta","label":"Beta fixture"}', TAG),
      );
    });
  });

  it('refresh button only calls router.refresh and issues no fetch', async () => {
    const calls = stubFetch(() => d08(200, '{}', TAG));
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Refresh server proof' }),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });

  it('shows a safe static label on 503 and does not sign out', async () => {
    const calls = stubFetch(() => d08(503, '{"code":"web_unavailable"}'));
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Compute 4 + 9' }),
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => undefined);
    expect(replace).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('web_unavailable');
  });
});

describe('D08FixtureView private boundary', () => {
  it('renders no private subtree and issues no request for a replaced tag', async () => {
    const calls = stubFetch(() => d08(200, '{}', TAG));
    mount(playerTag('b'), TAG); // page admitted for A, browser owner is B
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(screen.queryByText('Alpha fixture')).toBeNull();
    expect(screen.queryByText('Beta fixture')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Read alpha' })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('hides private data and ends the owner on a validated 401', async () => {
    const calls = stubFetch(() => d08(401, '{"code":"unauthenticated"}'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Read alpha' }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(screen.queryByText('Alpha fixture')).toBeNull();
    expect(screen.queryByText('Beta fixture')).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('hides private data and ends the owner on a validated 409', async () => {
    stubFetch(() => d08(409, '{"code":"web_owner_changed"}'));
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Compute 4 + 9' }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(screen.queryByText('Alpha fixture')).toBeNull();
    expect(screen.queryByText(/Sum/)).toBeNull();
  });

  it('never renders a late DTO after the owner retired mid-flight', async () => {
    const gate = deferred<Response>();
    stubFetch(() => gate.promise);
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Compute 4 + 9' }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Read alpha',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    // Owner replaced: the boundary retires the fence while the request is outstanding.
    await act(async () => {
      probed!.retire();
    });
    await act(async () => {
      gate.resolve(d08(200, '{"sum":13}', TAG));
    });
    expect(screen.queryByText('Sum 13')).toBeNull();
  });
});
