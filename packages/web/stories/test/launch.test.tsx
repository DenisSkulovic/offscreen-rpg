import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { LaunchStatusScreen, NewStoryScreen } from '../src';
import { isPreAdmissionRefusal } from '../src/use-launch';
import { id, launchRecord, OWNER_TAG, startMockServer } from './msw';
import { renderScoped } from './render';

// vi.restoreAllMocks (the restoreMocks setting) does not undo spies on happy-dom's
// Storage under Vitest 5; each spy's own mockRestore does.
const storageSpies: Array<{ mockRestore(): void }> = [];
function spyOnSessionStorage(method: 'getItem' | 'setItem' | 'removeItem') {
  const spy = vi.spyOn(window.sessionStorage, method);
  storageSpies.push(spy);
  return spy;
}
afterEach(() => {
  for (const spy of storageSpies.splice(0)) {
    spy.mockRestore();
  }
});

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const server = startMockServer();
const KEY = 'offscreen.launch.user';
const pin = { profileId: id(1), revisionId: id(2) };

let sent: string[] = [];
beforeEach(() => {
  window.sessionStorage.clear();
  push.mockClear();
  sent = [];
  server.events.removeAllListeners();
  server.events.on('request:start', ({ request }) => {
    sent.push(`${request.method} ${new URL(request.url).pathname}`);
  });
});
const count = (method: string) =>
  sent.filter((line) => line.startsWith(`${method} /api/stories/launches/`))
    .length;

function catalogue(defaultPin: typeof pin | null = pin) {
  server.use(
    http.get('*/api/dev/capabilities', () =>
      HttpResponse.json({ code: 'not_found' }, { status: 404 }),
    ),
    http.get('*/api/storyteller/profiles', () =>
      HttpResponse.json({
        default: defaultPin,
        items: [
          {
            profileId: pin.profileId,
            headRevisionId: pin.revisionId,
            kind: 'builtin',
            builtinKey: 'novelist',
            name: 'Novelist',
            description: null,
            presentation: {},
            creativeDefaults: null,
          },
        ],
      }),
    ),
    http.get('*/api/starter/*', () => HttpResponse.json({ items: [] })),
    http.post('*/api/stories/launch-quotes', async ({ request }) =>
      HttpResponse.json({
        launchId: id(9),
        quoteToken: 'token',
        phaseCaps: { initialization: '10', opening: '20' },
        total: '30',
        expiresAt: '2030-01-01T00:00:00.000Z',
        effectiveSelection: {
          ...((await request.json()) as object),
          inspect: false,
        },
      }),
    ),
  );
}

async function quoted(meta?: Record<string, unknown>) {
  const user = userEvent.setup();
  renderScoped(
    <NewStoryScreen
      userId="user"
      ownerTag={OWNER_TAG}
      requestedExecutionMode="live"
    />,
    meta,
  );
  await catalogueShown();
  await user.type(screen.getByLabelText(/story about/), 'Fish');
  await user.click(screen.getByRole('button', { name: 'Show the cost' }));
  await screen.findByRole('region', { name: 'Cost' });
  return user;
}
// The default storyteller is shown once the catalogue has loaded.
const catalogueShown = () =>
  waitFor(() =>
    expect(
      screen.getByRole('combobox', { name: 'Storyteller' }),
    ).toHaveTextContent('Novelist'),
  );
const begin = () => screen.getByRole('button', { name: 'Begin' });
const problem = (
  code: string,
  extra: Record<string, unknown> = {},
  status = 404,
) =>
  HttpResponse.json(
    { type: 'about:blank', code, ...extra, status },
    { status },
  );

describe('new story', () => {
  it('STW-11 counts UTF-16 units and drops the quote on an edit', async () => {
    catalogue();
    const user = await quoted();
    await user.type(screen.getByLabelText(/story about/), '\u{1F41F}');
    expect(screen.getByText('6 / 24000')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cost' })).toBeNull();
    expect(begin()).toBeDisabled();
  });

  it('offers the inspection opt-in only to a reported capability', async () => {
    catalogue();
    const user = await quoted();
    expect(screen.queryByRole('checkbox', { name: /Inspect/ })).toBeNull();
    cleanup();

    server.use(
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: true, hold: true }),
      ),
    );
    const bodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('launch-quotes')) {
        void request
          .clone()
          .json()
          .then((body) => bodies.push(body));
      }
    });
    renderScoped(
      <NewStoryScreen
        userId="user"
        ownerTag={OWNER_TAG}
        requestedExecutionMode="live"
      />,
    );
    await user.click(await screen.findByRole('checkbox', { name: /Inspect/ }));
    await catalogueShown();
    await user.type(screen.getByLabelText(/story about/), 'Fish');
    await user.click(screen.getByRole('button', { name: 'Show the cost' }));
    await screen.findByRole('region', { name: 'Cost' });
    expect(bodies.at(-1)).toMatchObject({ inspect: true });
  });

  it('drops the quote on a hold toggle and launches with hold', async () => {
    catalogue();
    const policies: unknown[] = [];
    server.use(
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: false, hold: true }),
      ),
      http.put('*/api/stories/launches/:launchId', async ({ request }) => {
        const body = (await request.json()) as { openingPolicy: string };
        policies.push(body.openingPolicy);
        return problem('hold_not_permitted', {}, 403);
      }),
    );
    const user = await quoted();
    await user.click(await screen.findByRole('checkbox', { name: /Hold/ }));
    expect(screen.queryByRole('region', { name: 'Cost' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show the cost' }));
    await screen.findByRole('region', { name: 'Cost' });
    await user.click(begin());
    await waitFor(() => expect(policies).toEqual(['hold']));
    // A pre-admission refusal leaves no unresolved launch behind.
    await waitFor(() => expect(window.sessionStorage.getItem(KEY)).toBeNull());
  });

  it('quotes the exact picked reference edition', async () => {
    catalogue();
    const quotedBodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('launch-quotes')) {
        void request
          .clone()
          .json()
          .then((body) => quotedBodies.push(body));
      }
    });
    server.use(
      http.get('*/api/collections', ({ request }) =>
        HttpResponse.json({
          items:
            new URL(request.url).searchParams.get('scope') === 'mine'
              ? [{ collectionId: id(7), edition: 3, title: 'Tides' }]
              : [],
        }),
      ),
    );
    const user = await quoted();
    await user.click(screen.getByRole('button', { name: 'Add references' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Tides' }));
    // A changed selection drops the earlier quote.
    expect(screen.queryByRole('region', { name: 'Cost' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show the cost' }));
    await screen.findByRole('region', { name: 'Cost' });
    expect(quotedBodies.at(-1)).toMatchObject({
      references: [{ collectionId: id(7), edition: 3 }],
    });
  });

  it('STW-16 STW-17 records first and sends one PUT on a double click', async () => {
    catalogue();
    let storedAtPut: string | null = null;
    server.use(
      http.put('*/api/stories/launches/:launchId', () => {
        storedAtPut = window.sessionStorage.getItem(KEY);
        return HttpResponse.json(
          {
            launchId: id(9),
            storyId: id(3),
            statusUrl: `/api/stories/launches/${id(9)}`,
          },
          { status: 202 },
        );
      }),
    );
    const user = await quoted();
    await user.dblClick(begin());
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/stories/launches/${id(9)}`),
    );
    expect(count('PUT')).toBe(1);
    expect(storedAtPut).toContain('"quoteToken":"token"');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('STW-16 STW-20 reads status once after a lost response and never resends', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () => HttpResponse.error()),
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_unknown'),
      ),
    );
    const user = await quoted();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([count('PUT'), count('GET')]).toEqual([1, 1]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(begin()).toBeDisabled();
  });

  it('STW-21 keeps the record when a refusal is incomplete or not the canonical pair', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () =>
        HttpResponse.json({ code: 'hold_not_permitted' }, { status: 403 }),
      ),
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_unknown'),
      ),
    );
    const user = await quoted();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([count('PUT'), count('GET')]).toEqual([1, 1]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it('STW-20 does not accept HTTP 200 as a launch acknowledgement', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () =>
        HttpResponse.json(
          {
            launchId: id(9),
            storyId: id(3),
            statusUrl: `/api/stories/launches/${id(9)}`,
          },
          { status: 200 },
        ),
      ),
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_unknown'),
      ),
    );
    const user = await quoted();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([count('PUT'), count('GET')]).toEqual([1, 1]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-14 explains an unavailable default storyteller', async () => {
    catalogue(null);
    renderScoped(
      <NewStoryScreen
        userId="user"
        ownerTag={OWNER_TAG}
        requestedExecutionMode="live"
      />,
    );
    expect(
      await screen.findByText(/default storyteller is unavailable/),
    ).toBeInTheDocument();
  });
});

describe('pre-admission refusal', () => {
  it('STW-21 requires the canonical code and status together', () => {
    expect(isPreAdmissionRefusal(new ApiError(403, 'hold_not_permitted'))).toBe(
      true,
    );
    expect(isPreAdmissionRefusal(new ApiError(404, 'hold_not_permitted'))).toBe(
      false,
    );
    expect(isPreAdmissionRefusal(new ApiError(403, 'invalid_problem'))).toBe(
      false,
    );
    expect(
      isPreAdmissionRefusal(new ApiError(409, 'decision_superseded')),
    ).toBe(false);
  });
});

describe('a session that ends during a launch', () => {
  it('AW-19 reads no status and moves nobody, and keeps the record', async () => {
    catalogue();
    const scope = new AbortController();
    server.use(
      http.put('*/api/stories/launches/:launchId', () => {
        scope.abort();
        return HttpResponse.error();
      }),
    );
    const user = await quoted({ scope: scope.signal });
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([count('PUT'), count('GET')]).toEqual([1, 0]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('AW-19 STW-16 sends nothing once the scope has ended', async () => {
    catalogue();
    const scope = new AbortController();
    const user = await quoted({ scope: scope.signal });
    scope.abort();
    await user.click(begin());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(count('PUT')).toBe(0);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe('a launch record that cannot be read', () => {
  it.each([
    ['is not JSON', () => window.sessionStorage.setItem(KEY, '{')],
    ['is not a launch', () => window.sessionStorage.setItem(KEY, 'null')],
    [
      'cannot be loaded',
      () => {
        spyOnSessionStorage('getItem').mockImplementation(() => {
          throw new Error('denied');
        });
      },
    ],
  ])(
    'STW-18 says so and never overwrites a record that %s',
    async (_name, seed) => {
      catalogue();
      seed();
      const write = spyOnSessionStorage('setItem');
      // A quote is shown, so only the record keeps Begin disabled.
      const user = await quoted();
      expect(screen.getByText(/cannot read its record/)).toBeInTheDocument();
      expect(begin()).toBeDisabled();
      await user.click(begin());
      expect(write.mock.calls.filter(([key]) => key === KEY)).toEqual([]);
      expect(count('PUT')).toBe(0);
    },
  );

  it('STW-18 does not crash the status screen when the record cannot be removed', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(launchRecord(id(9))));
    const remove = spyOnSessionStorage('removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    server.use(
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_not_admitted'),
      ),
    );
    renderScoped(
      <LaunchStatusScreen
        launchId={id(9)}
        userId="user"
        ownerTag={OWNER_TAG}
      />,
    );
    await screen.findByRole('link', { name: 'Start again' });
    await waitFor(() => expect(remove).toHaveBeenCalled());
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });
});

describe('launch status', () => {
  const pointer = () =>
    window.sessionStorage.setItem(KEY, JSON.stringify(launchRecord(id(9))));
  const status = () =>
    renderScoped(
      <LaunchStatusScreen
        launchId={id(9)}
        userId="user"
        ownerTag={OWNER_TAG}
      />,
    );

  it('STW-25 keeps the record while the start is unknown', async () => {
    pointer();
    let header: string | null = null;
    server.use(
      http.get('*/api/stories/launches/:launchId', ({ request }) => {
        header = request.headers.get('X-Offscreen-Quote');
        return problem('launch_unknown', {
          certainAfter: '2030-01-01T00:00:00.000Z',
        });
      }),
    );
    status();
    await screen.findByText(/can be certain after/);
    expect(header).toBe('token');
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it('STW-25 does not treat a body-less 404 as proven absence', async () => {
    pointer();
    server.use(
      http.get(
        '*/api/stories/launches/:launchId',
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    status();
    expect(
      await screen.findByText(/Do not begin it again/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Start again' })).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it('STW-25 shows an address the transport refuses as uncertain, with a check', async () => {
    renderScoped(
      <LaunchStatusScreen launchId=".." userId="user" ownerTag={OWNER_TAG} />,
    );
    expect(
      await screen.findByText(/Do not begin it again/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /check/i })).toBeInTheDocument();
  });

  it('STW-25 clears the record only once absence is proven', async () => {
    pointer();
    server.use(
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_not_admitted'),
      ),
    );
    status();
    await screen.findByRole('link', { name: 'Start again' });
    await waitFor(() => expect(window.sessionStorage.getItem(KEY)).toBeNull());
    expect(screen.getByText('Fish')).toBeInTheDocument();
  });

  it('STW-22 shows held initialization without claiming foundations are ready', async () => {
    server.use(
      http.get('*/api/stories/launches/:launchId', () =>
        HttpResponse.json({
          launchId: id(9),
          storyId: id(3),
          phase: 'held',
          foundationReady: false,
          firstPublicationId: null,
          updatedAt: '2030-01-01T00:00:00.000Z',
          actions: { checkStatus: true },
        }),
      ),
    );
    status();
    await screen.findByText(/foundations is on hold/i);
    expect(screen.queryByText(/Foundations ready/)).toBeNull();
  });

  it('STW-22 shows a held start with only the offered action', async () => {
    server.use(
      http.get('*/api/stories/launches/:launchId', () =>
        HttpResponse.json({
          launchId: id(9),
          storyId: id(3),
          phase: 'held',
          foundationReady: true,
          firstPublicationId: null,
          updatedAt: '2030-01-01T00:00:00.000Z',
          actions: {
            checkStatus: false,
            reviewOpeningCost: { expectedFoundationId: id(4) },
          },
        }),
      ),
    );
    status();
    await screen.findByRole('link', { name: 'Review opening cost' });
    expect(screen.queryByRole('link', { name: 'Open first scene' })).toBeNull();
    expect(sent.every((line) => line.startsWith('GET '))).toBe(true);
  });
});
