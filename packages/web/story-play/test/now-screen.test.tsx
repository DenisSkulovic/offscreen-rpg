import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NowScreen } from '../src/screens/now-screen';
import type { StoryView } from '@offscreen/story-play/renewal/schemas';
import {
  API,
  FakeEventSource,
  OWNER,
  passage,
  problem,
  renderWithQuery,
  STORY,
  uuid,
  view,
} from './fixtures';
import { server } from './server';

const POINTER = `offscreen.command.${OWNER}.${STORY}`;
const first = passage(1, 'The tide is <b>out</b>.');
const ATTEMPT = uuid(8);

const accepted = () => HttpResponse.json({ stepId: uuid(5) }, { status: 202 });

function setup(read: () => StoryView = () => view(first)) {
  const sent: { url: string; body: unknown; stored: string | null }[] = [];
  server.use(http.get(API, () => HttpResponse.json(read())));
  return sent;
}

function choiceHandler(respond: () => Response | Promise<Response>) {
  const sent: { url: string; body: unknown; stored: string | null }[] = [];
  server.use(
    http.post(`${API}/passages/:number/choice`, async ({ request }) => {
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

const renderNow = () =>
  renderWithQuery(<NowScreen storyId={STORY} ownerTag={OWNER} />);

async function choose(label = 'Open the door') {
  const button = await screen.findByRole('button', { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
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

  it('SPW-1 SPW-2 SPW-5 shows the passage as text and each option once with the reported maximum', async () => {
    setup();
    renderNow();
    expect(
      await screen.findByText('The tide is <b>out</b>.'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Open the door' }),
    ).toHaveLength(1);
    expect(screen.getAllByText(/Draws at most US\$0\.012 /)).toHaveLength(2);
  });

  it('SPW-5 SPW-8 SPW-9 records the choice, then sends it once with the shown maximum', async () => {
    setup();
    const sent = choiceHandler(accepted);
    renderNow();
    await choose('Walk away');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.url).toBe(`${API}/passages/1/choice`);
    expect(sent[0]?.body).toEqual({ option: 1, maximum: '12000' });
    expect(JSON.parse(sent[0]?.stored ?? 'null')).toEqual({
      storyId: STORY,
      command: { kind: 'choose', passage: 1, option: 1, maximum: '12000' },
    });
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
  });

  it('SPW-9 sends nothing when the record cannot be written', async () => {
    setup();
    const sent = choiceHandler(accepted);
    const spy = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    renderNow();
    await choose();
    expect(await screen.findByText(/cannot keep a record/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    spy.mockRestore();
  });

  it('SPW-7 SPW-13 shows the new maximum on maximum_changed, clears the record and starts nothing', async () => {
    setup();
    choiceHandler(() => problem(409, 'maximum_changed', { maximum: '20000' }));
    renderNow();
    await choose();
    expect(
      await screen.findByText(/nothing was admitted. It is now US\$0\.02/),
    ).toBeInTheDocument();
    expect(window.sessionStorage.getItem(POINTER)).toBeNull();
  });

  it('SPW-20 SPW-21 names an exhausted allowance, and the daily limit with when to continue', async () => {
    setup();
    choiceHandler(() => problem(402, 'allowance_used_up'));
    renderNow();
    await choose();
    expect(await screen.findByText(/allowance cannot pay/)).toBeInTheDocument();
    server.use(
      http.post(`${API}/passages/:number/choice`, () =>
        problem(429, 'daily_steps_used_up', { until: 'tomorrow 09:00' }),
      ),
    );
    await choose();
    expect(await screen.findByText(/tomorrow 09:00/)).toBeInTheDocument();
  });

  it('SPW-13 SPW-12 keeps the record after a lost response and reads the story once', async () => {
    let reads = 0;
    setup(() => {
      reads += 1;
      return view(first);
    });
    choiceHandler(() => HttpResponse.error());
    renderNow();
    await choose();
    expect(await screen.findByText(/not yet known/)).toBeInTheDocument();
    expect(window.sessionStorage.getItem(POINTER)).not.toBeNull();
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Walk away' })).toBeDisabled();
  });

  it('SPW-12 clears the record when the story view shows a continuation of that passage', async () => {
    let admitted = false;
    setup(() =>
      admitted
        ? view(first, {
            continuation: { state: 'writing', activity: 'drafting' },
          })
        : view(first),
    );
    choiceHandler(() => HttpResponse.error());
    renderNow();
    await choose();
    await screen.findByText(/not yet known/);
    admitted = true;
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    await waitFor(() => {
      expect(window.sessionStorage.getItem(POINTER)).toBeNull();
    });
    expect(
      await screen.findByText('The Storyteller is drafting.'),
    ).toBeInTheDocument();
  });

  it('SPW-10 keeps an unreadable record and enables no paid control', async () => {
    window.sessionStorage.setItem(POINTER, '{not json');
    setup();
    renderNow();
    expect(
      await screen.findByText(/cannot read its record/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
    expect(window.sessionStorage.getItem(POINTER)).toBe('{not json');
  });

  it('SPW-8 never sends a record found at mount again', async () => {
    window.sessionStorage.setItem(
      POINTER,
      JSON.stringify({
        storyId: STORY,
        command: { kind: 'choose', passage: 1, option: 0, maximum: '12000' },
      }),
    );
    setup();
    const sent = choiceHandler(accepted);
    renderNow();
    expect(
      (await screen.findAllByText(/not confirmed yet/)).length,
    ).toBeGreaterThan(0);
    expect(sent).toHaveLength(0);
  });

  it('SPW-6 SPW-23 options are inert once the step is under way', async () => {
    setup(() =>
      view(first, { continuation: { state: 'writing', activity: 'reading' } }),
    );
    renderNow();
    expect(
      await screen.findByText('The Storyteller is reading.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-14 SPW-21 offers no choice and names the reason the story view reports', async () => {
    setup(() =>
      view(first, {
        next: {
          maximum: '12000',
          blocked: { code: 'daily_steps_used_up', until: 'tomorrow' },
        },
      }),
    );
    renderNow();
    expect(await screen.findByText(/used up.*tomorrow/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-44 SPW-17 before passage 1 shows the opening step, and retries a failed one with its attempt', async () => {
    setup(() =>
      view(null, {
        continuation: {
          state: 'failed',
          reason: 'deadline',
          retry: { attemptId: ATTEMPT, maximum: '15000' },
        },
      }),
    );
    let body: unknown;
    server.use(
      http.post(`${API}/attempts/${ATTEMPT}/retry`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ attemptId: ATTEMPT }, { status: 202 });
      }),
    );
    renderNow();
    expect(await screen.findByText(/ran out of time/)).toBeInTheDocument();
    await choose('Try this step again');
    await waitFor(() => {
      expect(body).toEqual({ maximum: '15000' });
    });
  });

  it('SPW-44 before passage 1 shows a held opening as an uncertain charge', async () => {
    setup(() => view(null, { continuation: { state: 'held' } }));
    renderNow();
    expect(
      (
        await screen.findAllByText(
          /not yet known whether this step was charged/,
        )
      ).length,
    ).toBeGreaterThan(0);
  });

  it('SPW-24 removes the prose when access is refused', async () => {
    server.use(http.get(API, () => problem(404, 'not_found')));
    renderNow();
    expect(
      await screen.findByRole('heading', {
        name: 'This story is not available',
      }),
    ).toBeInTheDocument();
  });

  it('SPW-26 a change notice prompts a read of the story', async () => {
    let current = view(first);
    setup(() => current);
    renderNow();
    await screen.findByText('The tide is <b>out</b>.');
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    current = view(passage(2, 'The tide returns.'));
    FakeEventSource.opened[0]?.send({ storyId: STORY });
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
  });
});
