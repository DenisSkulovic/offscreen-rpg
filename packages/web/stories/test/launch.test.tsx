import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { ApiError } from '@offscreen/web-http';
import { LaunchStatusScreen, NewStoryScreen } from '../src';
import { isPreAdmissionRefusal } from '../src/use-launch';
import { id, launchRecord, OWNER_TAG, startMockServer } from './msw';
import { renderScoped } from './render';

// vi.restoreAllMocks (the restoreMocks setting) does not undo spies on happy-dom's
// Storage under Vitest 5; each spy's own mockRestore does.
const storageSpies: { mockRestore(): void }[] = [];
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
const KEY = `offscreen.launch.${OWNER_TAG}`;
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
      HttpResponse.json(quoteFor(askedFrom(await request.json()))),
    ),
  );
}

interface Asked {
  premise?: string;
}
function askedFrom(body: unknown): Asked {
  if (typeof body !== 'object' || body === null) {
    throw new Error('expected a launch-quote request object');
  }
  const premise: unknown = Reflect.get(body, 'premise');
  return { ...body, ...(typeof premise === 'string' ? { premise } : {}) };
}
/** Fresh for this long beyond the client's margin before expiry. */
let freshMs = 10 * 60_000;
/** Each selection has its own token and maximum: `Fish` may draw 30 micro-USD, others 40. */
function quoteFor(asked: Asked) {
  return {
    launchId: id(9),
    quoteToken: `token-${asked.premise ?? 'prepared'}`,
    phaseCaps: { initialization: '10', opening: '20' },
    total: asked.premise === 'Fish' ? '30' : '40',
    expiresAt: new Date(Date.now() + 30_000 + freshMs).toISOString(),
    // The server pins the default profile when none was chosen.
    effectiveSelection: { profilePin: pin, ...asked, inspect: false },
  };
}
beforeEach(() => {
  freshMs = 10 * 60_000;
});

async function typed(meta?: Record<string, unknown>) {
  const user = userEvent.setup();
  renderScoped(
    <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
    meta,
  );
  await catalogueShown();
  await user.type(screen.getByLabelText(/story about/), 'Fish');
  return user;
}

/** Typed, with the maximum shown beside Begin. */
async function quoted(meta?: Record<string, unknown>) {
  const user = await typed(meta);
  await screen.findByText(/^Up to \$0\.00003 /);
  return user;
}
// The default storyteller is shown once the catalogue has loaded.
const catalogueShown = () =>
  waitFor(() =>
    expect(
      screen.getByRole('combobox', { name: /Storyteller/ }),
    ).toHaveTextContent('Default: Novelist'),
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
  it('STW-11 counts UTF-16 units against the Stories bound and drops the quote on an edit', async () => {
    catalogue();
    const user = await quoted();
    await user.type(screen.getByLabelText(/story about/), '\u{1F41F}');
    expect(
      screen.getByText(`6 / ${String(STORY_LIMITS.directionUnits)}`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Up to /)).toBeNull();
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
        request
          .clone()
          .json()
          .then((body) => bodies.push(body))
          .catch(() => undefined);
      }
    });
    renderScoped(
      <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
    );
    await user.click(await screen.findByRole('checkbox', { name: /Inspect/ }));
    await catalogueShown();
    await user.type(screen.getByLabelText(/story about/), 'Fish');
    await screen.findByText(/^Up to /);
    expect(bodies.at(-1)).toMatchObject({ inspect: true });
  });

  it('launches with hold when it is toggled', async () => {
    catalogue();
    const policies: unknown[] = [];
    server.use(
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: false, hold: true }),
      ),
      http.put('*/api/stories/launches/:launchId', async ({ request }) => {
        const body: unknown = await request.json();
        policies.push(
          typeof body === 'object' && body !== null
            ? Reflect.get(body, 'openingPolicy')
            : undefined,
        );
        return problem('hold_not_permitted', {}, 403);
      }),
    );
    const user = await quoted();
    await user.click(await screen.findByRole('checkbox', { name: /Hold/ }));
    await user.click(begin());
    await waitFor(() => {
      expect(policies).toEqual(['hold']);
    });
    // A pre-admission refusal leaves no unresolved launch behind.
    await waitFor(() => {
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });
  });

  it('quotes the exact picked reference edition', async () => {
    catalogue();
    const quotedBodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('launch-quotes')) {
        request
          .clone()
          .json()
          .then((body) => quotedBodies.push(body))
          .catch(() => undefined);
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
    expect(screen.queryByText(/^Up to /)).toBeNull();
    await screen.findByText(/^Up to /);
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
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(`/stories/launches/${id(9)}`);
    });
    expect(count('PUT')).toBe(1);
    expect(storedAtPut).toContain('"quoteToken":"token-Fish"');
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
      <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
    );
    expect(
      await screen.findByText(/default storyteller is unavailable/),
    ).toBeInTheDocument();
  });
});

describe('starting in one action', () => {
  const quoteBodies: unknown[] = [];
  beforeEach(() => {
    quoteBodies.length = 0;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('launch-quotes')) {
        request
          .clone()
          .json()
          .then((body) => quoteBodies.push(body))
          .catch(() => undefined);
      }
    });
  });
  const accepted = () => {
    server.use(
      http.put('*/api/stories/launches/:launchId', () =>
        HttpResponse.json(
          {
            launchId: id(9),
            storyId: id(3),
            statusUrl: `/api/stories/launches/${id(9)}`,
          },
          { status: 202 },
        ),
      ),
    );
  };

  it('STW-34 Begin quotes and sends with the maximum beside it, no cost step', async () => {
    catalogue();
    accepted();
    const user = await quoted();
    expect(screen.queryByRole('button', { name: /cost/i })).toBeNull();
    expect(begin()).toHaveAccessibleDescription(
      'Up to $0.00003 of your sponsored allowance.',
    );
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(`/stories/launches/${id(9)}`);
    });
    expect(count('PUT')).toBe(1);
  });

  it('STW-34 Begin is enabled only while a quote of exactly the current selection is shown', async () => {
    catalogue();
    const user = await typed();
    expect(screen.queryByText(/^Up to /)).toBeNull();
    expect(begin()).toBeDisabled();
    await user.click(begin());
    await screen.findByText(/^Up to \$0\.00003 /);
    expect(begin()).toBeEnabled();
    expect(count('PUT')).toBe(0);
  });

  it('STW-34 an edit withdraws the shown maximum; Begin then sends the new quote it shows', async () => {
    catalogue();
    const bodies: unknown[] = [];
    server.use(
      http.put('*/api/stories/launches/:launchId', async ({ request }) => {
        bodies.push(await request.json());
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
    await user.type(screen.getByLabelText(/story about/), '2');
    expect(screen.queryByText(/^Up to /)).toBeNull();
    expect(begin()).toBeDisabled();
    await screen.findByText(/^Up to \$0\.00004 /);
    await user.click(begin());
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({
      quoteToken: 'token-Fish2',
      selection: { premise: 'Fish2' },
    });
  });

  it('STW-34 reads the quote again before it goes stale, so the shown maximum stays consentable', async () => {
    catalogue();
    freshMs = 1_200;
    await quoted();
    const quotes = () =>
      sent.filter((line) => line.endsWith('launch-quotes')).length;
    const first = quotes();
    await waitFor(
      () => {
        expect(quotes()).toBeGreaterThan(first);
      },
      { timeout: 4_000 },
    );
    freshMs = 10 * 60_000;
    expect(
      await screen.findByText(/^Up to \$0\.00003 /, {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    expect(begin()).toBeEnabled();
  });

  it('STW-12 starts without a chosen Storyteller profile', async () => {
    catalogue();
    accepted();
    const user = await quoted();
    await user.click(begin());
    await waitFor(() => {
      expect(count('PUT')).toBe(1);
    });
    expect(quoteBodies.at(-1)).not.toHaveProperty('profilePin');
    expect(quoteBodies.at(-1)).not.toHaveProperty('title');
  });

  it('STW-19 the record holds only the identity, quote and own selection, under the incarnation', async () => {
    catalogue();
    let stored: unknown = null;
    server.use(
      http.put('*/api/stories/launches/:launchId', () => {
        stored = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null');
        return HttpResponse.error();
      }),
      http.get('*/api/stories/launches/:launchId', () =>
        problem('launch_unknown'),
      ),
    );
    // A record of another session incarnation does not belong to this one.
    window.sessionStorage.setItem(
      'offscreen.launch.v1.player.other',
      JSON.stringify(launchRecord(id(8))),
    );
    const user = await quoted();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect(stored).toEqual({
      launchId: id(9),
      quoteToken: 'token-Fish',
      selection: quoteBodies.at(-1),
    });
  });

  it('STW-29 beginning a story is a labelled native form submitted from the keyboard', async () => {
    catalogue();
    accepted();
    const user = await quoted();
    const form = screen.getByRole('form', { name: 'Begin a story' });
    expect(form.tagName).toBe('FORM');
    begin().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(count('PUT')).toBe(1);
    });
  });
});

describe('a start that cannot be recorded or is refused before admission', () => {
  it('STW-17 sends nothing and tells the participant when the record cannot be written', async () => {
    catalogue();
    const user = await quoted();
    spyOnSessionStorage('setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /cannot keep a record of the start, so nothing was sent/i,
    );
    expect(count('PUT')).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-21 removes the record and shows the reason for a refusal made before admission', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () =>
        problem('selection_stale', {}, 409),
      ),
    );
    const user = await quoted();
    await user.click(begin());
    expect(
      await screen.findByText(/one of your choices has changed/i),
    ).toBeInTheDocument();
    expect(count('PUT')).toBe(1);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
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

describe('a start whose answer is lost or refused for another session', () => {
  const found = () =>
    HttpResponse.json({
      launchId: id(9),
      storyId: id(3),
      phase: 'held',
      foundationReady: false,
      firstPublicationId: null,
      updatedAt: '2030-01-01T00:00:00.000Z',
      actions: { checkStatus: true },
    });

  it('STW-20 STW-16 moves to the launch when the status read finds the start a lost response hid', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () => HttpResponse.error()),
      http.get('*/api/stories/launches/:launchId', found),
    );
    const user = await quoted();
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(`/stories/launches/${id(9)}`);
    });
    expect([count('PUT'), count('GET')]).toEqual([1, 1]);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('STW-16 sends no status read and keeps the record when the start is refused for another session', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () =>
        problem('web_owner_changed', {}, 409),
      ),
      http.get('*/api/stories/launches/:launchId', found),
    );
    const user = await quoted();
    await user.click(begin());
    await waitFor(() => {
      expect(count('PUT')).toBe(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(count('GET')).toBe(0);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-20 shows the start as uncertain and keeps the record when the status read is refused for another session', async () => {
    catalogue();
    server.use(
      http.put('*/api/stories/launches/:launchId', () => HttpResponse.error()),
      http.get('*/api/stories/launches/:launchId', () =>
        problem('web_owner_changed', {}, 409),
      ),
    );
    const user = await quoted();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([count('PUT'), count('GET')]).toEqual([1, 1]);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-34 sends nothing when the shown quote has gone stale, and shows a fresh one', async () => {
    catalogue();
    const user = await quoted();
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000);
    const before = sent.filter((line) => line.endsWith('launch-quotes')).length;
    await user.click(begin());
    expect(count('PUT')).toBe(0);
    await waitFor(() => {
      expect(
        sent.filter((line) => line.endsWith('launch-quotes')).length,
      ).toBeGreaterThan(before);
    });
  });
});

describe('a launch record that cannot be read', () => {
  it.each([
    [
      'is not JSON',
      () => {
        window.sessionStorage.setItem(KEY, '{');
      },
    ],
    [
      'is not a launch',
      () => {
        window.sessionStorage.setItem(KEY, 'null');
      },
    ],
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
    async (...[, seed]) => {
      catalogue();
      seed();
      const write = spyOnSessionStorage('setItem');
      // The selection is complete, so only the record keeps Begin disabled.
      const user = await typed();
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
    renderScoped(<LaunchStatusScreen launchId={id(9)} ownerTag={OWNER_TAG} />);
    await screen.findByRole('link', { name: 'Start again' });
    await waitFor(() => {
      expect(remove).toHaveBeenCalled();
    });
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
  });
});

describe('launch status', () => {
  const pointer = () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(launchRecord(id(9))));
  };
  const status = () =>
    renderScoped(<LaunchStatusScreen launchId={id(9)} ownerTag={OWNER_TAG} />);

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
    renderScoped(<LaunchStatusScreen launchId=".." ownerTag={OWNER_TAG} />);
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
    await waitFor(() => {
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });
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

  it('STW-30 announces checking a start politely, never as started (unverified: not checked with a screen reader)', async () => {
    pointer();
    let answer: () => void = () => undefined;
    server.use(
      http.get(
        '*/api/stories/launches/:launchId',
        () =>
          new Promise<Response>((resolve) => {
            answer = () => {
              resolve(problem('launch_unknown'));
            };
          }),
      ),
    );
    status();
    const region = screen.getByRole('status');
    await waitFor(() =>
      expect(region).toHaveTextContent('Checking whether your story started.'),
    );
    answer();
    await screen.findByText(/Do not begin it again/);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).not.toHaveTextContent(/started|ready/i);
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
