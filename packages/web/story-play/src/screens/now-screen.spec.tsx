import type { Passage, StoryView } from '@offscreen/story-play/schemas';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { held, servePost, serveStory } from '../../test/fixtures/api';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import {
  FakeEventSource,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { renderWithQuery } from '../../test/fixtures/render';
import { breakStorage } from '../../test/fixtures/storage';
import {
  accepted,
  API,
  OWNER,
  passage,
  problem,
  RECORD,
  STORY,
  uuid,
  view,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyKeys } from '../story-keys';
import { NowScreen } from './now-screen';

const CHOICE = 'passages/:number/choice';
const TEXT = 'The tide is <b>out</b>.';
const first = passage(1, TEXT);
const writing = view(first, {
  continuation: { state: 'writing', activity: 'drafting' },
});

const failedStep = view(null, {
  continuation: {
    state: 'failed',
    reason: 'deadline',
    retry: { attemptId: uuid(8), maximum: '15000' },
  },
});

const serve = (read: () => StoryView | Response = () => view(first)) =>
  serveStory(read);
const illustrated = (illustration: Passage['illustration']) =>
  view({ ...first, ...(illustration && { illustration }) });

const renderNow = (initial?: StoryView, client = scopedQueryClient()) =>
  renderWithQuery(
    <NowScreen storyId={STORY} ownerTag={OWNER} initial={initial} />,
    client,
  );

const alerts = () => screen.getByRole('alert');
const announced = () => screen.getByRole('status');
const stored = () => window.sessionStorage.getItem(RECORD);
const option = (name = 'Open the door') => screen.getByRole('button', { name });

async function press(name = 'Open the door') {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  await userEvent.click(button);
}

beforeEach(stubEventSource);
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Now: reading', () => {
  it('SPW-1 SPW-2 SPW-5 shows the passage as text and each option once, with no amount', async () => {
    serve();
    renderNow();
    expect(announced()).toHaveTextContent('Loading the story.');
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'The Lagoon' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Open the door' }),
    ).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(/\$/);
    expect(announced()).toBeEmptyDOMElement();
  });

  it('SPW-4 links to the journal, and to the archive of the current passage where it answers', async () => {
    serve();
    server.use(
      http.get(`${API}/passages/1/library`, () => HttpResponse.json({})),
    );
    renderNow();
    const nav = await screen.findByRole('navigation', { name: 'Story' });
    expect(within(nav).getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'href',
      `/stories/${STORY}/history`,
    );
    expect(
      await within(nav).findByRole('link', { name: 'Archive' }),
    ).toHaveAttribute('href', `/stories/${STORY}/archive`);
  });

  it('SPW-35 shows the server snapshot before any read answers', () => {
    server.use(http.get(API, held(accepted).respond));
    renderNow(view(first));
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-24 does not start from a snapshot of a story since refused', () => {
    server.use(http.get(API, held(accepted).respond));
    const client = scopedQueryClient();
    client.setQueryData(storyKeys.refusal(OWNER, STORY), true);
    renderNow(view(first), client);
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
  });

  it('SPW-14 states no limit that the server did not send, nor the maximum it did', async () => {
    serve(() => view(first, { next: { maximum: '12000' } }));
    renderNow();
    expect(
      await screen.findByRole('button', { name: 'Open the door' }),
    ).toBeEnabled();
    expect(document.body).not.toHaveTextContent(
      /12.?000|0\.012|limit|allowance|maximum|\$/i,
    );
  });

  it('SPW-24 removes the prose when access is refused', async () => {
    serve(() => problem(404, 'not_found'));
    renderNow();
    expect(
      await screen.findByRole('heading', {
        name: 'This story is not available',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My stories' })).toHaveAttribute(
      'href',
      '/stories',
    );
    expect(announced()).toHaveTextContent('This story is not available.');
  });

  it('SPW-24 an outage reads as unavailable, and Try again reads the story', async () => {
    let answer: StoryView | undefined = undefined;
    serve(() => answer ?? problem(400, 'invalid_request'));
    renderNow();
    expect(
      await within(alerts()).findByText('The story is unavailable right now.'),
    ).toBeInTheDocument();
    answer = view(first);
    await userEvent.click(
      within(alerts()).getByRole('button', { name: 'Try again' }),
    );
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-34 keeps the passage when a refresh fails, and Refresh reads again', async () => {
    let answer: StoryView | Response = view(first);
    serve(() => answer);
    renderNow();
    await screen.findByText(TEXT);
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    answer = problem(400, 'invalid_request');
    FakeEventSource.opened[0]?.send({ storyId: STORY });
    expect(
      await within(alerts()).findByText(/could not be refreshed/),
    ).toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    answer = view(passage(2, 'The tide returns.'));
    await userEvent.click(
      within(alerts()).getByRole('button', { name: 'Refresh' }),
    );
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(alerts()).toBeEmptyDOMElement();
  });

  it('SPW-22 SPW-26 says when the connection is lost, and when live updates are, keeping the passage', async () => {
    serve();
    renderNow();
    await screen.findByText(TEXT);
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    FakeEventSource.opened[0]?.fail();
    expect(
      screen.getByText(/Live updates are unavailable/),
    ).toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    FakeEventSource.opened[0]?.open();
    expect(
      screen.queryByText(/Live updates are unavailable/),
    ).not.toBeInTheDocument();
    onlineManager.setOnline(false);
    expect(await screen.findByText(/You are offline/)).toBeInTheDocument();
  });

  it('SPW-26 SPW-34 a change notice reads the story again, and the new passage is announced', async () => {
    let current = view(first);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    current = view(passage(2, 'The tide returns.'));
    FakeEventSource.opened[0]?.send({ storyId: STORY });
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(announced()).toHaveTextContent('A new passage is ready.');
  });

  it('SPW-27 offers a new passage to a reader elsewhere on the page, and goes there only when asked', async () => {
    vi.spyOn(
      HTMLHeadingElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue(new DOMRect(0, -500));
    let current = view(first);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    current = view(passage(2, 'The tide returns.'));
    FakeEventSource.opened[0]?.send({ storyId: STORY });
    const offer = await screen.findByRole('button', {
      name: 'Read new passage',
    });
    const heading = screen.getByRole('heading', { name: 'Passage 2' });
    expect(heading).not.toHaveFocus();
    await userEvent.click(offer);
    expect(heading).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Read new passage' }),
    ).not.toBeInTheDocument();
  });
});

describe('Now: choosing', () => {
  it('SPW-5 SPW-8 SPW-9 records the choice, then sends it once with the reported maximum', async () => {
    serve();
    const sent = servePost(CHOICE, accepted);
    renderNow();
    await press('Walk away');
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
      expect(stored()).toBeNull();
    });
  });

  it('SPW-9 sends nothing when the record cannot be written', async () => {
    serve();
    const sent = servePost(CHOICE, accepted);
    breakStorage('setItem');
    renderNow();
    await press();
    expect(
      await within(alerts()).findByText(/cannot keep a record/),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('SPW-5 SPW-7 SPW-13 says something changed on maximum_changed, with no amount, clears the record and starts nothing', async () => {
    serve();
    servePost(CHOICE, () =>
      problem(409, 'maximum_changed', { maximum: '20000' }),
    );
    renderNow();
    await press();
    expect(
      await within(alerts()).findByText(
        /Something changed, so nothing was started/,
      ),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\$/);
    expect(stored()).toBeNull();
  });

  it('SPW-20 names an exhausted allowance', async () => {
    serve();
    servePost(CHOICE, () => problem(402, 'allowance_used_up'));
    renderNow();
    await press();
    expect(
      await within(alerts()).findByText(/allowance cannot pay/),
    ).toBeInTheDocument();
  });

  it('SPW-49 says writing is paused', async () => {
    serve();
    servePost(CHOICE, () => problem(503, 'writing_paused'));
    renderNow();
    await press();
    expect(
      await within(alerts()).findByText(
        'Writing is paused for now. Nothing was started.',
      ),
    ).toBeInTheDocument();
  });

  it('SPW-13 SPW-12 keeps the record after a lost response and reads the story once', async () => {
    const story = serve();
    servePost(CHOICE, () => HttpResponse.error());
    renderNow();
    await press();
    expect(
      await within(alerts()).findByText(/not yet known/),
    ).toBeInTheDocument();
    expect(stored()).not.toBeNull();
    expect(story.reads).toBeGreaterThanOrEqual(2);
    expect(option('Walk away')).toBeDisabled();
  });

  it('SPW-12 clears the record when the story view shows a continuation of that passage', async () => {
    let admitted = false;
    serve(() => (admitted ? writing : view(first)));
    servePost(CHOICE, () => HttpResponse.error());
    renderNow();
    await press();
    await within(alerts()).findByText(/not yet known/);
    admitted = true;
    await press('Check status');
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(
      await screen.findByText('The Storyteller is drafting.'),
    ).toBeInTheDocument();
    expect(announced()).toHaveTextContent('Your choice was received.');
  });

  it('SPW-10 keeps an unreadable record and enables no paid control', async () => {
    window.sessionStorage.setItem(RECORD, '{not json');
    serve(() => illustrated({ state: 'none', maximum: '40000' }));
    renderNow();
    expect(
      await within(alerts()).findByText(/cannot read its record/),
    ).toBeInTheDocument();
    expect(option()).toBeDisabled();
    expect(option('Illustrate this passage')).toBeDisabled();
    expect(stored()).toBe('{not json');
  });

  it('SPW-10 an unreadable record disables the retry of a failed step too', async () => {
    window.sessionStorage.setItem(RECORD, '{not json');
    serve(() => failedStep);
    renderNow();
    expect(
      await screen.findByRole('button', { name: 'Try this step again' }),
    ).toBeDisabled();
  });

  it('SPW-6 SPW-15 SPW-34 while a choice is being sent, says so and does not call it unconfirmed', async () => {
    serve();
    const answer = held(accepted);
    const sent = servePost(CHOICE, answer.respond);
    renderNow();
    await press();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(announced()).toHaveTextContent('Sending your request.');
    expect(screen.getAllByText(/Sending your request/)).toHaveLength(2);
    expect(
      screen.queryByRole('region', { name: 'Unconfirmed request' }),
    ).not.toBeInTheDocument();
    expect(option()).toBeDisabled();
    answer.release();
    await waitFor(() => {
      expect(option()).toBeEnabled();
    });
  });

  it('SPW-8 never sends a record found at mount again, and forgets those of other sessions', async () => {
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({
        storyId: STORY,
        command: { kind: 'choose', passage: 1, option: 0, maximum: '12000' },
      }),
    );
    window.sessionStorage.setItem('offscreen.command.old.story', 'x');
    serve();
    const sent = servePost(CHOICE, accepted);
    renderNow();
    expect(
      (await screen.findAllByText(/not confirmed yet/)).length,
    ).toBeGreaterThan(0);
    expect(announced()).toHaveTextContent('not confirmed yet');
    expect(
      screen.getByRole('region', { name: 'Unconfirmed request' }),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
    expect(
      window.sessionStorage.getItem('offscreen.command.old.story'),
    ).toBeNull();
  });

  it('SPW-12 clears a record found at mount that the story view shows admitted', async () => {
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({
        storyId: STORY,
        command: { kind: 'choose', passage: 1, option: 0, maximum: '12000' },
      }),
    );
    serve(() => writing);
    renderNow();
    await screen.findByText('The Storyteller is drafting.');
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
  });

  it('SPW-6 SPW-23 options are inert once the step is under way', async () => {
    serve(() =>
      view(first, { continuation: { state: 'writing', activity: 'reading' } }),
    );
    renderNow();
    expect(
      await screen.findByText('The Storyteller is reading.'),
    ).toBeInTheDocument();
    expect(option()).toBeDisabled();
  });

  it('SPW-44 SPW-17 before passage 1 shows the opening step, and retries a failed one with its attempt', async () => {
    serve(() => failedStep);
    const sent = servePost(`attempts/${uuid(8)}/retry`, accepted);
    renderNow();
    expect(await screen.findByText(/ran out of time/)).toBeInTheDocument();
    await press('Try this step again');
    await waitFor(() => {
      expect(sent.map((call) => call.body)).toEqual([{ maximum: '15000' }]);
    });
  });
});

describe('Now: illustrations', () => {
  it('SPW-45 shows nothing where the story has no illustrations', async () => {
    serve();
    renderNow();
    await screen.findByText(TEXT);
    expect(screen.queryByText(/llustrat/)).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('SPW-45 SPW-46 shows the image below the text, and hides one that cannot load without disturbing the passage', async () => {
    serve(() => illustrated({ state: 'shown', width: 10, height: 10 }));
    renderNow();
    const image = await screen.findByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(
      screen.getByText(TEXT).compareDocumentPosition(image) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    image.dispatchEvent(new Event('error'));
    await waitFor(() => {
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    expect(option()).toBeInTheDocument();
  });

  it('SPW-45 SPW-47 shows a pending illustration quietly, and the passage stays readable and playable', async () => {
    serve(() => illustrated({ state: 'pending' }));
    renderNow();
    const pending = await screen.findByText('Illustration pending');
    expect(pending.closest('[role="alert"], [aria-live]')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /llustrat/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeVisible();
    await waitFor(() => {
      expect(option()).toBeEnabled();
    });
    expect(option('Walk away')).toBeEnabled();
  });

  it('SPW-48 reads the current story again while its illustration is pending and shows the image in place', async () => {
    // Real time keeps passing, so the screen settles; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current = illustrated({ state: 'pending' });
    serve(() => current);
    renderNow();
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    current = illustrated({ state: 'shown', width: 64, height: 32 });
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(
      await screen.findByRole('img', { name: 'Illustration of passage 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Illustration pending')).not.toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-45 SPW-47 offers an illustration without an amount and sends the reported maximum once, then reads the story again', async () => {
    let current = illustrated({ state: 'none', maximum: '40000' });
    serve(() => current);
    const sent = servePost('passages/1/illustration', () => {
      current = illustrated({ state: 'pending' });
      return HttpResponse.json(
        { illustrationId: uuid(9), replayed: false },
        { status: 202 },
      );
    });
    renderNow();
    await screen.findByRole('button', { name: 'Illustrate this passage' });
    expect(document.body).not.toHaveTextContent(/\$/);
    await press('Illustrate this passage');
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '40000' }]);
  });
});
