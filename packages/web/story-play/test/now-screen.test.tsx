import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryView } from '@offscreen/story-play/schemas';
import { storyKeys } from '../src/queries';
import { NowScreen } from '../src/screens/now-screen';
import {
  API,
  FakeEventSource,
  OWNER,
  problem,
  publication,
  quoteHandler,
  renderWithQuery,
  STORY,
  uuid,
  view,
} from './fixtures';
import { server } from './server';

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

const POINTER = `offscreen.command.${OWNER}.${STORY}`;
const first = publication(1, 'The tide is <b>out</b>.');
const second = publication(2, 'The tide returns.');

function setup(read: () => StoryView = () => view('a', first)) {
  const reads: Request[] = [];
  const quotes = quoteHandler();
  server.use(
    http.get(API, ({ request }) => {
      reads.push(request);
      return HttpResponse.json(read());
    }),
    quotes.handler,
  );
  return { reads, quotes };
}

const renderNow = () =>
  renderWithQuery(<NowScreen storyId={STORY} ownerTag={OWNER} />);

async function choose(label = 'Open the door') {
  const button = await screen.findByRole('button', { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

const accepted = () =>
  HttpResponse.json(
    {
      operationId: uuid(101),
      admissionId: uuid(7),
      attemptId: uuid(8),
    },
    { status: 202 },
  );

function putHandler(respond: () => Response | Promise<Response>) {
  const sent: { url: string; body: unknown; stored: string | null }[] = [];
  server.use(
    http.put(`${API}/decisions/:operationId`, async ({ request }) => {
      sent.push({
        url: request.url,
        body: await request.json(),
        stored: window.sessionStorage.getItem(POINTER),
      });
      return respond();
    }),
  );
  return sent;
}

function statusHandler(respond: () => Response) {
  const checked: string[] = [];
  server.use(
    http.get(`${API}/operations/:operationId`, ({ params }) => {
      checked.push(String(params.operationId));
      return respond();
    }),
  );
  return checked;
}

function itemAt<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new Error(`missing item ${String(index)}`);
  }
  return item;
}

const operation = () =>
  HttpResponse.json({
    operationId: uuid(103),
    storyId: STORY,
    kind: 'decision',
    admissionId: uuid(7),
    attemptId: uuid(8),
    state: 'running',
    publicationId: null,
    updatedAt: '2026-12-07T00:00:00.000Z',
    actions: { checkStatus: true },
  });

async function commandKeyOf(request: Request): Promise<string> {
  const body: unknown = await request.json();
  const commandKey: unknown =
    typeof body === 'object' && body !== null
      ? Reflect.get(body, 'commandKey')
      : undefined;
  if (typeof commandKey !== 'string') {
    throw new Error('expected a quote request with a commandKey');
  }
  return commandKey;
}

describe('Now', () => {
  beforeEach(() => {
    FakeEventSource.opened = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it('SPW-26 marks progress as possibly stale only while the stream is lost', async () => {
    setup(() => view('a', first, { actions: {}, phase: 'writing' }));
    renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    const stale = /Progress may be out of date/;
    expect(screen.queryByText(stale)).not.toBeInTheDocument();
    expect(FakeEventSource.opened).toHaveLength(1);
    const source = itemAt(FakeEventSource.opened, 0);

    source.fail();
    expect(screen.getByText(stale)).toBeInTheDocument();
    expect(screen.getByText('The tide is <b>out</b>.')).toBeInTheDocument();

    source.send({
      type: 'ready',
      protocol: 1,
      tier: 'player',
      owner: OWNER,
      storyId: STORY,
    });
    expect(screen.queryByText(stale)).not.toBeInTheDocument();
    // Let the revalidation of the loss settle inside the test.
    await act(() => delay(20));
  });

  it('SPW-1 SPW-2 SPW-5 shows the passage as text, each option once with its maximum', async () => {
    const { reads } = setup();
    renderNow();
    expect(
      await screen.findByText('The tide is <b>out</b>.'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Open the door' }),
    ).toHaveLength(1);
    expect(
      await screen.findAllByText(/at most US\$0\.012 from your sponsored/),
    ).toHaveLength(2);
    expect(itemAt(reads, 0).headers.get('x-offscreen-owner')).toBe(OWNER);
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'href',
      `/stories/${STORY}/history`,
    );
  });

  it('SPW-8 SPW-9 quotes afresh on the click and records the choice before one PUT', async () => {
    const { quotes } = setup();
    const sent = putHandler(async () => {
      await delay(30);
      return accepted();
    });
    renderNow();
    const button = await screen.findByRole('button', { name: 'Open the door' });
    await waitFor(() => expect(button).toBeEnabled());
    const previews = quotes.keys.length;
    await userEvent.dblClick(button);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    await waitFor(() => expect(button).toBeEnabled());
    expect(sent).toHaveLength(1);
    expect(quotes.keys).toHaveLength(previews + 1);
    const key = itemAt(quotes.keys, quotes.keys.length - 1);
    const command = itemAt(sent, 0);
    expect(command.url).toBe(`${API}/decisions/${key}`);
    expect(command.body).toEqual({
      quoteToken: 'token-103',
      expectedPublicationId: first.id,
      optionOrdinal: 0,
    });
    if (command.stored === null) {
      throw new Error('missing pointer');
    }
    expect(command.stored).not.toContain(OWNER);
  });

  it('SPW-11 records only the identity, kind, story and quote reference', async () => {
    const { quotes } = setup();
    const sent = putHandler(() => accepted());
    renderNow();
    await choose();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const stored = itemAt(sent, 0).stored;
    if (stored === null) {
      throw new Error('missing record');
    }
    expect(JSON.parse(stored)).toEqual({
      operationId: quotes.keys.at(-1),
      storyId: STORY,
      quoteToken: 'token-103',
      request: {
        purpose: 'decision',
        tuple: { expectedPublicationId: first.id, optionOrdinal: 0 },
      },
    });
  });

  const earlierRecord = () =>
    JSON.stringify({
      operationId: uuid(5),
      storyId: STORY,
      quoteToken: 'token-earlier',
      request: {
        purpose: 'decision',
        tuple: { expectedPublicationId: first.id, optionOrdinal: 0 },
      },
    });

  it('SPW-11 a record of another session incarnation does not block this one and is forgotten', async () => {
    setup();
    const earlier = `offscreen.command.v1.earlier.tag.${STORY}`;
    window.sessionStorage.setItem(earlier, earlierRecord());
    const sent = putHandler(() => accepted());
    renderNow();
    await waitFor(() => {
      expect(window.sessionStorage.getItem(earlier)).toBeNull();
    });
    await choose();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(screen.queryByText(/not confirmed yet/)).toBeNull();
  });

  it('SPW-11 the same record written under this session incarnation blocks every paid control', async () => {
    const { quotes } = setup();
    window.sessionStorage.setItem(POINTER, earlierRecord());
    const sent = putHandler(() => accepted());
    renderNow();
    expect(
      await screen.findByRole('button', { name: 'Check status' }),
    ).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Open the door' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(sent).toHaveLength(0);
    expect(quotes.keys).toHaveLength(0);
    expect(window.sessionStorage.getItem(POINTER)).toBe(earlierRecord());
  });

  it('SPW-7 sends nothing when the fresh maximum is higher than the shown one', async () => {
    let total = '12000';
    setup();
    server.use(quoteHandler(() => total).handler);
    const sent = putHandler(() => accepted());
    renderNow();
    await screen.findAllByText(/US\$0\.012 /);
    total = '15000';
    await choose();
    expect(await screen.findByText(/maximum went up/)).toBeInTheDocument();
    expect(screen.getByText(/US\$0\.015 /)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('SPW-9 sends nothing when the record cannot be written', async () => {
    setup();
    const sent = putHandler(() => accepted());
    spyOnSessionStorage('setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    renderNow();
    await choose();
    expect(await screen.findByText(/nothing was sent/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['a dropped response', () => HttpResponse.error()],
    ['transaction_failed', () => problem(409, 'transaction_failed')],
    ['a malformed success', () => HttpResponse.json({}, { status: 202 })],
  ])(
    'SPW-12 SPW-14 after %s checks once, never resends or requotes',
    async (...[, respond]) => {
      const { quotes } = setup();
      const sent = putHandler(respond);
      const checked = statusHandler(() => problem(404, 'not_available'));
      renderNow();
      await screen.findAllByText(/US\$0\.012 /);
      await choose();
      const check = await screen.findByRole('button', {
        name: 'Check status',
      });
      expect(await screen.findByText(/Do not repeat it/)).toBeInTheDocument();
      // SPW-14: no lifetime the server did not send.
      expect(screen.queryByText(/minutes/)).toBeNull();
      const quoted = quotes.keys.length;
      expect(sent).toHaveLength(1);
      expect(checked).toEqual([quotes.keys.at(-1)]);
      expect(screen.getByRole('button', { name: 'Walk away' })).toBeDisabled();

      // Still the same boundary and no receipt: it stays unresolved.
      await userEvent.click(check);
      await waitFor(() => {
        expect(checked).toHaveLength(2);
      });
      await waitFor(() => expect(check).toBeEnabled());
      expect(window.sessionStorage.getItem(POINTER)).not.toBeNull();
      expect(sent).toHaveLength(1);
      expect(quotes.keys).toHaveLength(quoted);
    },
  );

  it('SPW-20 shows an exhausted allowance as such, sends nothing and records nothing', async () => {
    setup();
    const sent = putHandler(() => accepted());
    renderNow();
    await screen.findAllByText(/US\$0\.012 /);
    server.use(
      http.post(`${API}/quotes`, () => problem(402, 'insufficient_allowance')),
    );
    await choose();
    expect(
      await screen.findByText(/sponsored allowance is not enough/),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
  });

  it('SPW-16 a refused PUT because the quote expired says nothing was started and clears the record', async () => {
    setup();
    const sent = putHandler(() => problem(409, 'quote_expired'));
    renderNow();
    await choose();
    expect(
      await screen.findByText(/quoted maximum expired\. Nothing was started/),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
  });

  it('SPW-13 clears the record only for a canonical pre-admission refusal', async () => {
    setup();
    const sent = putHandler(() => problem(403, 'forbidden'));
    const checked = statusHandler(() => problem(404, 'not_available'));
    renderNow();
    await choose();
    expect(await screen.findByText(/Nothing was started/)).toBeInTheDocument();
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(sent).toHaveLength(1);
    expect(checked).toHaveLength(0);
  });

  it.each([
    [
      'an incomplete refusal',
      () => HttpResponse.json({ code: 'forbidden' }, { status: 403 }),
    ],
    ['a contradictory status', () => problem(400, 'decision_superseded')],
    [
      'HTTP 200 instead of 202',
      () =>
        HttpResponse.json(
          {
            operationId: uuid(101),
            admissionId: uuid(7),
            attemptId: uuid(8),
          },
          { status: 200 },
        ),
    ],
  ])(
    'SPW-12 SPW-13 keeps the record after %s and checks status once',
    async (...[, respond]) => {
      setup();
      const sent = putHandler(respond);
      const checked = statusHandler(() => problem(404, 'not_available'));
      renderNow();
      await choose();
      expect(await screen.findByText(/Do not repeat it/)).toBeInTheDocument();
      expect(sent).toHaveLength(1);
      expect(checked).toHaveLength(1);
      expect(window.sessionStorage.getItem(POINTER)).not.toBeNull();
    },
  );

  it('SPW-8 does not queue or replay a command when connectivity returns', async () => {
    const { quotes } = setup();
    const sent = putHandler(() => HttpResponse.error());
    const checked = statusHandler(() => HttpResponse.error());
    renderNow();
    await screen.findAllByText(/US\$0\.012 /);
    onlineManager.setOnline(false);
    await choose();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await waitFor(() => {
      expect(checked).toHaveLength(1);
    });
    const quoted = quotes.keys.length;

    onlineManager.setOnline(true);
    expect(await screen.findByText(/Do not repeat it/)).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(checked).toHaveLength(1);
    expect(quotes.keys).toHaveLength(quoted);

    onlineManager.setOnline(false);
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    await waitFor(() => {
      expect(checked).toHaveLength(2);
    });
    onlineManager.setOnline(true);
    await act(() => delay(50));
    expect(checked).toHaveLength(2);
    expect(sent).toHaveLength(1);
    expect(quotes.keys).toHaveLength(quoted);
  });

  it('SPW-12 clears the record when the status read finds the lost command', async () => {
    setup();
    putHandler(() => HttpResponse.error());
    statusHandler(operation);
    renderNow();
    await choose();
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(
      screen.queryByRole('button', { name: 'Check status' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-12 releases an unrecorded choice only once the story has moved past it', async () => {
    let current = view('a', first);
    setup(() => current);
    const sent = putHandler(() => HttpResponse.error());
    statusHandler(() => problem(404, 'not_available'));
    renderNow();
    await choose();
    const check = await screen.findByRole('button', { name: 'Check status' });
    current = view('b', second);
    await userEvent.click(check);
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(await screen.findByText(/no longer allows/)).toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it.each([
    [
      'SPW-17 releases an unrecorded retry once a later attempt is offered',
      'Retry',
      () =>
        view('a', null, {
          phase: 'failed',
          actions: {
            retry: { admissionId: uuid(7), expectedAttemptId: uuid(8) },
          },
        }),
      () =>
        view('b', null, {
          phase: 'failed',
          actions: {
            retry: { admissionId: uuid(7), expectedAttemptId: uuid(9) },
          },
        }),
      '/retries/',
    ],
    [
      'SPW-17 releases an unrecorded retry once the story has completed',
      'Retry',
      () =>
        view('a', null, {
          phase: 'failed',
          actions: {
            retry: { admissionId: uuid(7), expectedAttemptId: uuid(8) },
          },
        }),
      () => view('b', second),
      '/retries/',
    ],
    [
      'SPW-23 releases an unrecorded opening start once the foundation has moved',
      'Start the opening',
      () =>
        view('a', null, {
          phase: 'held',
          actions: {
            reviewOpeningCost: { expectedFoundationId: uuid(50) },
          },
        }),
      () => view('b', first),
      '/opening-start/',
    ],
  ] as const)('%s', async (_title, label, before, after, path) => {
    let current = before();
    setup(() => current);
    server.use(
      http.put(`${API}${path}:operationId`, () => HttpResponse.error()),
    );
    statusHandler(() => problem(404, 'not_available'));
    renderNow();
    await choose(label);
    const check = await screen.findByRole('button', {
      name: 'Check status',
    });
    current = after();
    await userEvent.click(check);
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(await screen.findByText(/no longer allows/)).toBeInTheDocument();
  });

  it('SPW-12 releases a command the server proves it never admitted', async () => {
    setup();
    putHandler(() => HttpResponse.error());
    let quoteHeader: string | null = null;
    let expired = false;
    server.use(
      http.get(`${API}/operations/:operationId`, ({ request }) => {
        quoteHeader = request.headers.get('X-Offscreen-Quote');
        return problem(404, expired ? 'command_not_admitted' : 'not_available');
      }),
    );
    renderNow();
    await choose();
    const check = await screen.findByRole('button', { name: 'Check status' });
    await userEvent.click(check);
    await waitFor(() => {
      expect(quoteHeader).toBe('token-103');
    });
    expect(window.sessionStorage.getItem(POINTER)).not.toBeNull();

    expired = true;
    await userEvent.click(check);
    expect(await screen.findByText(/was not accepted/)).toBeInTheDocument();
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Open the door' }),
      ).toBeEnabled(),
    );
  });

  it('SPW-12 asks again before calling a command unrecorded once the story moved', async () => {
    let current = view('a', first);
    setup(() => current);
    putHandler(() => HttpResponse.error());
    let asked = 0;
    // The command commits between the status read and the story read of the check.
    statusHandler(() => {
      asked += 1;
      return asked < 3 ? problem(404, 'not_available') : operation();
    });
    renderNow();
    await choose();
    const check = await screen.findByRole('button', { name: 'Check status' });
    current = view('b', second);
    await userEvent.click(check);
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(screen.queryByText(/no longer allows/)).not.toBeInTheDocument();
    expect(asked).toBe(3);
  });

  it('SPW-12 AW-17 keeps the record when the PUT is refused for another session', async () => {
    setup();
    const sent = putHandler(() => problem(409, 'web_owner_changed'));
    const checked = statusHandler(() => operation());
    renderNow();
    await choose();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await act(() => delay(50));
    expect(checked).toHaveLength(0);
    expect(window.sessionStorage.getItem(POINTER)).not.toBeNull();
  });

  it.each([
    [
      'is not JSON',
      () => {
        window.sessionStorage.setItem(POINTER, '{');
      },
    ],
    [
      'is not a command',
      () => {
        window.sessionStorage.setItem(POINTER, '{}');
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
    'SPW-10 says so and sends nothing when the record %s',
    async (...[, seed]) => {
      const { quotes } = setup();
      seed();
      const write = spyOnSessionStorage('setItem');
      const sent = putHandler(() => accepted());
      renderNow();
      expect(
        await screen.findByText(/cannot read its record/),
      ).toBeInTheDocument();
      // Long enough for a quote to have been read, had the control been live.
      await act(() => delay(100));
      const button = screen.getByRole('button', { name: 'Open the door' });
      expect(button).toBeDisabled();
      await userEvent.click(button);
      expect(quotes.keys).toHaveLength(0);
      expect(write).not.toHaveBeenCalled();
      expect(sent).toHaveLength(0);
    },
  );

  it('SPW-8 sends one command when the player leaves and returns while quoting', async () => {
    setup();
    const sent = putHandler(async () => {
      await delay(150);
      return accepted();
    });
    const view1 = renderNow();
    await screen.findAllByText(/US\$0\.012 /);
    server.use(
      http.post(`${API}/quotes`, async ({ request }) => {
        const commandKey = await commandKeyOf(request);
        await delay(40);
        return HttpResponse.json({
          commandKey,
          quoteToken: `token-${commandKey}`,
          phaseCaps: { continuation: '12000' },
          total: '12000',
          expiresAt: '2030-01-01T00:00:00.000Z',
        });
      }),
    );
    const mount = () => (
      <QueryClientProvider client={view1.client}>
        <NowScreen storyId={STORY} ownerTag={OWNER} />
      </QueryClientProvider>
    );
    await choose();
    view1.unmount();
    render(mount());
    await choose();
    await act(() => delay(100));
    expect(sent).toHaveLength(1);
  });

  it('SPW-8 AW-19 sends nothing when the session scope ends while quoting', async () => {
    setup();
    const sent = putHandler(() => accepted());
    const scope = new AbortController();
    const rendered = renderNow();
    rendered.client.setDefaultOptions({
      queries: { retry: false },
      mutations: { retry: false, meta: { scope: scope.signal } },
    });
    await screen.findAllByText(/US\$0\.012 /);
    let answered = false;
    server.use(
      http.post(`${API}/quotes`, async ({ request }) => {
        const commandKey = await commandKeyOf(request);
        scope.abort();
        answered = true;
        return HttpResponse.json({
          commandKey,
          quoteToken: 'late',
          phaseCaps: { continuation: '12000' },
          total: '12000',
          expiresAt: '2030-01-01T00:00:00.000Z',
        });
      }),
    );
    await choose();
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => delay(50));
    expect(sent).toHaveLength(0);
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
  });

  it('SPW-23 keeps the passage when another choice took the boundary', async () => {
    let current = view('a', first);
    const { reads } = setup(() => current);
    const sent = putHandler(() => {
      current = view('b', first, { actions: {}, phase: 'writing' });
      return problem(409, 'decision_superseded');
    });
    renderNow();
    await choose();
    expect(await screen.findByText(/story moved on/)).toBeInTheDocument();
    expect(screen.getByText('The tide is <b>out</b>.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Walk away' })).toBeDisabled(),
    );
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    expect(reads.length).toBeGreaterThan(1);
    expect(sent).toHaveLength(1);
  });

  it('SPW-27 replaces the passage in place while the reader is at it, never moving focus', async () => {
    let current = view('a', first);
    const { reads } = setup(() => current);
    const { client } = renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    const journal = screen.getByRole('link', { name: 'Journal' });
    journal.focus();
    const key = storyKeys.story(OWNER, STORY);
    const data = client.getQueryData(key);
    await client.refetchQueries({ queryKey: key });
    expect(reads).toHaveLength(2);
    expect(client.getQueryData(key)).toBe(data);

    current = view('b', second);
    await client.refetchQueries({ queryKey: key });
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(screen.queryByText('The tide is <b>out</b>.')).toBeNull();
    expect(journal).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Read new passage' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-27 SPW-34 offers a new passage only to a reader elsewhere on the page', async () => {
    let current = view('a', first);
    setup(() => current);
    const { client } = renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    const journal = screen.getByRole('link', { name: 'Journal' });
    journal.focus();
    // The reader has scrolled past the passage heading.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: -500, width: 100, height: 20 }),
    );
    current = view('b', second);
    await client.refetchQueries({ queryKey: storyKeys.story(OWNER, STORY) });
    const offer = await screen.findByRole('button', {
      name: 'Read new passage',
    });
    expect(journal).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'A new passage is ready.',
    );
    await userEvent.click(offer);
    expect(screen.getByRole('heading', { name: 'Passage 2' })).toHaveFocus();
    expect(offer).not.toBeInTheDocument();
  });

  it('SPW-15 SPW-34 announces a received choice politely, never as an outcome', async () => {
    let current = view('a', first);
    setup(() => current);
    putHandler(() => {
      current = view('b', first, {
        actions: {},
        phase: 'writing',
        activeOperation: {
          operationId: uuid(103),
          admissionId: uuid(7),
          attemptId: uuid(8),
          state: 'running',
          acceptedOptionLabel: 'Open the door',
        },
      });
      return accepted();
    });
    renderNow();
    const status = await screen.findByRole('status');
    const alert = screen.getByRole('alert');
    await choose();
    await waitFor(() =>
      expect(status).toHaveTextContent(
        'Your choice was received. The next passage is being written.',
      ),
    );
    expect(status).not.toHaveTextContent(/ready|accepted/);
    expect(alert).toBeEmptyDOMElement();
  });

  it('SPW-16 SPW-34 announces a refusal and a failed refresh as alerts', async () => {
    setup();
    putHandler(() => problem(403, 'forbidden'));
    const { client } = renderNow();
    const alert = await screen.findByRole('alert');
    await choose();
    await waitFor(() => expect(alert).toHaveTextContent(/Nothing was started/));
    server.use(http.get(API, () => problem(503, 'unavailable')));
    await act(() =>
      client
        .refetchQueries({ queryKey: storyKeys.story(OWNER, STORY) })
        .catch(() => undefined),
    );
    await waitFor(() =>
      expect(alert).toHaveTextContent(/could not be refreshed/),
    );
  });

  it('SPW-22 shows a lost connection as offline, not as a lost stream or an outcome', async () => {
    setup(() => view('a', first, { actions: {}, phase: 'writing' }));
    renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    act(() => {
      onlineManager.setOnline(false);
      itemAt(FakeEventSource.opened, 0).fail();
    });
    expect(screen.getByText(/You are offline/)).toBeInTheDocument();
    expect(screen.queryByText(/Live updates are unavailable/)).toBeNull();
    expect(screen.getByText('The tide is <b>out</b>.')).toBeInTheDocument();
    act(() => {
      onlineManager.setOnline(true);
    });
    expect(screen.queryByText(/You are offline/)).toBeNull();
  });

  it('SPW-24 removes the prose when access is refused', async () => {
    setup();
    const { client } = renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    server.use(http.get(API, () => problem(404, 'not_available')));
    await client.refetchQueries({ queryKey: storyKeys.story(OWNER, STORY) });
    expect(
      await screen.findByText('This story is not available'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('The tide is <b>out</b>.'),
    ).not.toBeInTheDocument();
  });

  it('SPW-32 starts the opening with one consent beside its maximum', async () => {
    const foundation = uuid(50);
    setup(() =>
      view('a', null, {
        phase: 'held',
        actions: {
          reviewOpeningCost: { expectedFoundationId: foundation },
        },
      }),
    );
    const bodies: unknown[] = [];
    server.use(
      http.put(`${API}/opening-start/:operationId`, async ({ request }) => {
        bodies.push(await request.json());
        return accepted();
      }),
    );
    renderNow();
    expect(
      await screen.findByText(/at most US\$0\.012 from your sponsored/),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
    expect(
      screen.queryByRole('button', { name: 'Retry' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Review/ })).toBeNull();
    await choose('Start the opening');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({ expectedFoundationId: foundation });
  });

  it('SPW-24 SPW-40 ignores an older server snapshot of a story since refused', async () => {
    setup();
    server.use(http.get(API, () => problem(404, 'not_available')));
    const initial = view('a', first);
    const screenFor = () => (
      <NowScreen storyId={STORY} ownerTag={OWNER} initial={initial} />
    );
    const shown = renderWithQuery(screenFor());
    await act(() =>
      shown.client.refetchQueries({
        queryKey: storyKeys.story(OWNER, STORY),
      }),
    );
    shown.unmount();
    // The snapshot has been collected; a restored page still carries its old props.
    shown.client.removeQueries({ queryKey: storyKeys.story(OWNER, STORY) });
    render(
      <QueryClientProvider client={shown.client}>
        {screenFor()}
      </QueryClientProvider>,
    );
    expect(screen.queryByText('The tide is <b>out</b>.')).toBeNull();
    expect(
      await screen.findByText('This story is not available'),
    ).toBeInTheDocument();
  });

  it('SPW-17 retries only when offered, naming the expected attempt', async () => {
    setup(() =>
      view('a', null, {
        phase: 'failed',
        actions: {
          retry: { admissionId: uuid(7), expectedAttemptId: uuid(8) },
        },
      }),
    );
    const bodies: unknown[] = [];
    server.use(
      http.put(`${API}/retries/:operationId`, async ({ request }) => {
        bodies.push(await request.json());
        return accepted();
      }),
    );
    renderNow();
    await choose('Retry');
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]).toMatchObject({ expectedAttemptId: uuid(8) });
  });
});
