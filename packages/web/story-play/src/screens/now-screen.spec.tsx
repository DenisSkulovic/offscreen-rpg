import { scopedQueryClient } from '@offscreen/authn-web/testing';
import type { Passage, StoryView } from '@offscreen/story-play/schemas';
import {
  type DehydratedState,
  HydrationBoundary,
  onlineManager,
  type QueryClient,
} from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { held, servePost, serveStory } from '../../test/fixtures/api';
import {
  openStream,
  openStreams,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { isAfter, pageTitle } from '../../test/fixtures/page';
import { renderWithQuery } from '../../test/fixtures/render';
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
import { storyViewOptions } from '../queries';
import { loadStoryView } from '../server/load-story-view';
import { NowScreen } from './now-screen';

vi.mock('server-only', () => ({}));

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

const HOUR = 3_600_000;

/** What the route hands the page: the loader's read of `read`, on a server whose clock is `ahead` of ours. */
async function rendered(read: StoryView, ahead = 0) {
  serve(() => read);
  vi.setSystemTime(Date.now() + ahead);
  const state = await loadStoryView({
    apiOrigin: new URL(API).origin,
    cookie: 'session=1',
    ownerTag: OWNER,
    storyId: STORY,
  });
  vi.useRealTimers();
  return state;
}

/** The page as the route mounts it. */
const renderNow = ({
  state,
  client = scopedQueryClient(),
}: { state?: DehydratedState; client?: QueryClient } = {}) =>
  renderWithQuery(
    <HydrationBoundary state={state}>
      <NowScreen storyId={STORY} ownerTag={OWNER} />
    </HydrationBoundary>,
    client,
  );

const said = () => screen.findByRole('alert');
/** The step's words where a person reads them, apart from what the live region says. */
const step = () => screen.findByRole('region', { name: 'The next passage' });
/** The live regions are on the page from the start, before anything else: the request, the connection, a failure. */
const announced = () => screen.getAllByRole('status')[0];
const announcedLoss = () => screen.getAllByRole('status')[1];
const announcedFailure = () => screen.getAllByRole('status')[2];
const streamOpens = () =>
  waitFor(() => {
    expect(openStreams()).toHaveLength(1);
  });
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
  it('SPW-1 SPW-2 SPW-14 SPW-52 shows the passage as text and each option once, with no amount', async () => {
    serve();
    renderNow();
    expect(screen.getByText('Loading the story')).toBeInTheDocument();
    expect(pageTitle()).toBe('Story');
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(pageTitle()).toBe('The Lagoon');
    expect(screen.getByText('The Lagoon')).toHaveAttribute('dir', 'auto');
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

  it('SPW-35 shows what the server read, without reading it again', async () => {
    const state = await rendered(view(first));
    const story = serve();
    renderNow({ state });
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    await streamOpens();
    expect(story.reads).toBe(0);
  });

  it.each([
    ['ahead', HOUR],
    ['behind', -HOUR],
  ])(
    'SPW-62 a page shown again as it was first rendered does not bring back a story since refused, the server clock being %s',
    async (_name, ahead) => {
      const state = await rendered(view(first), ahead);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      serve(() => problem(404, 'not_found'));
      const { client, unmount } = renderNow({ state });
      await streamOpens();
      openStream().send({ storyId: STORY });
      await screen.findByRole('heading', {
        name: 'This story is not available',
      });
      unmount();
      for (const away of [0, HOUR]) {
        await vi.advanceTimersByTimeAsync(away);
        const again = renderNow({ state, client });
        expect(pageTitle()).toBe('This story is not available');
        expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
        again.unmount();
      }
    },
  );

  it.each([
    ['ahead', HOUR],
    ['behind', -HOUR],
  ])(
    'SPW-40 nor does it replace what was read since, the server clock being %s',
    async (_name, ahead) => {
      const state = await rendered(view(first), ahead);
      serve(() => view(passage(2, 'The tide returns.')));
      const { client, unmount } = renderNow({ state });
      await streamOpens();
      openStream().send({ storyId: STORY });
      await screen.findByText('The tide returns.');
      unmount();
      renderNow({ state, client });
      expect(screen.getByText('The tide returns.')).toBeInTheDocument();
      expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
    },
  );

  it('SPW-62 a visit after a refusal asks again at once, so access that returned shows the story', async () => {
    let answer: Response | undefined = problem(404, 'not_found');
    serve(() => answer ?? view(first));
    const { client, unmount } = renderNow();
    await screen.findByRole('heading', { name: 'This story is not available' });
    unmount();
    answer = undefined;
    renderNow({ client });
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-26 SPW-40 a newer page is read again as soon as the stream opens, whatever the clocks say', async () => {
    const client = scopedQueryClient();
    serve();
    await client.query(storyViewOptions(OWNER, STORY));
    const state = await rendered(view(passage(2, 'The tide returns.')), -HOUR);
    renderNow({ state, client });
    await streamOpens();
    openStream().open();
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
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

  it('SPW-24 SPW-52 removes the prose when access is refused, and leads to the list', async () => {
    serve(() => problem(404, 'not_found'));
    renderNow();
    expect(
      await screen.findByRole('link', { name: 'My stories' }),
    ).toHaveAttribute('href', '/stories');
    expect(pageTitle()).toBe('This story is not available');
    expect(announced()).toHaveTextContent('This story is not available.');
  });

  it('SPW-63 SPW-52 an outage says what could not be loaded, and Try again reads the story', async () => {
    let answer: StoryView | undefined = undefined;
    serve(() => answer ?? problem(400, 'invalid_request'));
    renderNow();
    expect(await said()).toHaveTextContent('The story could not be loaded.');
    expect(pageTitle()).toBe('Story');
    answer = view(first);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-63 SPW-54 SPW-79 keeps the passage when a refresh fails, says so below it, and Try again reads again', async () => {
    let answer: StoryView | Response = view(first);
    serve(() => answer);
    renderNow();
    await screen.findByText(TEXT);
    await streamOpens();
    answer = problem(400, 'invalid_request');
    openStream().send({ storyId: STORY });
    const failure = await said();
    expect(failure).toHaveTextContent('The story could not be refreshed.');
    expect(isAfter(failure, option('Walk away'))).toBe(true);
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    answer = view(passage(2, 'The tide returns.'));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SPW-22 SPW-65 says when the connection is lost, and when live updates are, keeping the passage', async () => {
    serve();
    renderNow();
    await screen.findByText(TEXT);
    await streamOpens();
    openStream().fail();
    expect(
      screen.getByText(/Live updates are unavailable/),
    ).toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    openStream().open();
    expect(
      screen.queryByText(/Live updates are unavailable/),
    ).not.toBeInTheDocument();
    onlineManager.setOnline(false);
    expect(
      await screen.findByText(/You are offline/, { selector: 'p:not([role])' }),
    ).toBeInTheDocument();
    expect(announcedLoss()).toHaveTextContent('You are offline.');
  });

  it('SPW-26 SPW-34 a change notice reads the story again, and the new passage is announced', async () => {
    let current = view(first);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await streamOpens();
    current = view(passage(2, 'The tide returns.'));
    openStream().send({ storyId: STORY });
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    expect(announced()).toHaveTextContent('A new passage is ready.');
  });

  it('SPW-80 SPW-34 a screen reader hears once that writing failed, after a passage that arrived too', async () => {
    let current = view(first);
    serve(() => current);
    const second = passage(2, 'The tide returns.');
    const sent = servePost(`attempts/${uuid(8)}/retry`, () =>
      problem(409, 'maximum_changed'),
    );
    renderNow();
    await screen.findByText(TEXT);
    await streamOpens();
    current = view(second, { continuation: writing.continuation });
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(announced()).toHaveTextContent('is being written');
    });
    current = view(second, { continuation: failedStep.continuation });
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(announcedFailure()).toHaveTextContent(
        /did not finish.*ran out of time/,
      );
    });
    expect(announced()).toBeEmptyDOMElement();
    const told = announcedFailure()?.firstElementChild;
    await press('Try this step again');
    expect(await said()).toHaveTextContent('Try again.');
    expect(sent).toHaveLength(1);
    expect(announced()).toBeEmptyDOMElement();
    expect(announcedFailure()?.firstElementChild).toBe(told);
  });

  it('SPW-80 a failure after a choice whose answer was lost is announced, and stays so', async () => {
    let current = view(first);
    serve(() => current);
    servePost(CHOICE, () => HttpResponse.error());
    renderNow();
    await streamOpens();
    await press();
    expect(await said()).toHaveTextContent(/not yet known/);
    current = view(
      { ...first, chosen: 0 },
      { continuation: failedStep.continuation },
    );
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(option('Try this step again')).toBeEnabled();
    });
    expect(stored()).toBeNull();
    expect(announcedFailure()).toHaveTextContent(/did not finish/);
  });

  it('SPW-80 a failure there when the page was opened is not announced, each later one is', async () => {
    let current = failedStep;
    serve(() => current);
    renderNow();
    await screen.findByText(/ran out of time/);
    await streamOpens();
    expect(announcedFailure()).toBeEmptyDOMElement();
    const failedAs = (attemptId: string) =>
      view(null, {
        continuation: {
          state: 'failed',
          reason: 'model_failure',
          retry: { attemptId, maximum: '15000' },
        },
      });
    current = failedAs(uuid(7));
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(announcedFailure()).toHaveTextContent('The writing model failed.');
    });
    const told = announcedFailure()?.firstElementChild;
    current = failedAs(uuid(6));
    openStream().send({ storyId: STORY });
    // The same words in a new element are told again.
    await waitFor(() => {
      expect(announcedFailure()?.firstElementChild).not.toBe(told);
    });
    expect(announcedFailure()).toHaveTextContent('The writing model failed.');
  });

  it('SPW-80 a screen reader hears that the connection is lost, and its return repeats nothing', async () => {
    serve(() => writing);
    renderNow();
    await screen.findByText(TEXT);
    act(() => {
      onlineManager.setOnline(false);
    });
    expect(announcedLoss()).toHaveTextContent('You are offline.');
    act(() => {
      onlineManager.setOnline(true);
    });
    expect(announcedLoss()).toBeEmptyDOMElement();
    expect(announced()).toHaveTextContent('The next passage is being written.');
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
    await streamOpens();
    current = view(passage(2, 'The tide returns.'));
    openStream().send({ storyId: STORY });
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

  it('SPW-7 SPW-13 SPW-16 a refused choice says why at the option pressed, clears the record, and can be made again', async () => {
    serve();
    const sent = servePost(CHOICE, () => problem(409, 'maximum_changed'));
    renderNow();
    await press();
    const refusal = await said();
    expect(refusal).toHaveTextContent(
      'Something changed, so nothing was started. Choose again.',
    );
    expect(option().closest('li')).toContainElement(refusal);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(stored()).toBeNull();
    await press();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it('SPW-16 SPW-23 a choice from a passage that the story has moved past says so once, at no option', async () => {
    let current = view(first);
    serve(() => current);
    servePost(CHOICE, () => {
      current = view(passage(2, 'The tide returns.'));
      return problem(409, 'out_of_date');
    });
    renderNow();
    await press();
    expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
    const refusal = await said();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(refusal.closest('li')).toBeNull();
  });

  it('SPW-13 SPW-12 SPW-85 keeps the record after a lost response, reads the story once and leaves the passage as it is', async () => {
    const story = serve();
    servePost(CHOICE, () => HttpResponse.error());
    renderNow();
    await press();
    expect(await said()).toHaveTextContent(/not yet known/);
    expect(stored()).not.toBeNull();
    expect(story.reads).toBeGreaterThanOrEqual(2);
    expect(option('Walk away')).toBeDisabled();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    expect(announced()).toHaveTextContent(
      /^Your last request is not confirmed yet\.$/,
    );
  });

  it('SPW-58 clears the record when the story view shows a continuation of that passage', async () => {
    let admitted = false;
    serve(() => (admitted ? writing : view(first)));
    servePost(CHOICE, () => HttpResponse.error());
    renderNow();
    await press();
    expect(await said()).toHaveTextContent(/not yet known/);
    admitted = true;
    await press('Check status');
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(
      await screen.findByText('The Storyteller is drafting.'),
    ).toBeInTheDocument();
    expect(announced()).toHaveTextContent('The next passage is being written.');
  });

  it('SPW-58 the view a page was rendered with resolves no recorded retry', async () => {
    const state = await rendered(
      view(null, { continuation: { state: 'writing', activity: 'drafting' } }),
    );
    const command = { kind: 'retry', attemptId: uuid(8), maximum: '15000' };
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({ storyId: STORY, command }),
    );
    serve(() => failedStep);
    renderNow({ state });
    await streamOpens();
    openStream().open();
    await waitFor(async () => {
      expect(await step()).toHaveTextContent(/ran out of time/);
    });
    expect(stored()).not.toBeNull();
    expect(option('Try this step again')).toBeDisabled();
  });

  it('SPW-10 keeps an unreadable record and enables no paid control', async () => {
    window.sessionStorage.setItem(RECORD, '{not json');
    serve(() => illustrated({ state: 'none', maximum: '40000' }));
    renderNow();
    expect(await said()).toHaveTextContent(/cannot read its record/);
    expect(option()).toBeDisabled();
    expect(option('Illustrate this passage')).toBeDisabled();
    expect(stored()).toBe('{not json');
  });

  it('SPW-6 SPW-34 SPW-77 while a choice is being sent, says so, keeps the focus on it and does not call it unconfirmed', async () => {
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
    expect(option()).toHaveFocus();
    expect(option()).toHaveAttribute('aria-disabled', 'true');
    expect(option('Walk away')).toBeDisabled();
    answer.release();
    await waitFor(() => {
      expect(option('Walk away')).toBeEnabled();
    });
  });

  it('SPW-8 SPW-11 SPW-12 never sends a record found at mount again, and forgets those of other sessions', async () => {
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

  describe('a choice whose request never arrived, sent again on purpose', () => {
    const again = () => screen.findByRole('button', { name: 'Send it again' });

    async function sendAgain(answer: () => Response) {
      let maximum = '12000';
      let arrives = false;
      serve(() => view(first, { next: { maximum } }));
      const sent = servePost(CHOICE, () =>
        arrives ? answer() : HttpResponse.error(),
      );
      renderNow();
      await press();
      expect(await said()).toHaveTextContent(/not yet known/);
      arrives = true;
      maximum = '15000';
      await press('Check status');
      const button = await again();
      await waitFor(() => {
        expect(button).toBeEnabled();
      });
      await userEvent.click(button);
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      return sent;
    }

    it('SPW-59 leaves once more unchanged, its maximum included, and settles', async () => {
      const [once, more] = await sendAgain(accepted);
      expect(more?.body).toEqual(once?.body);
      await waitFor(() => {
        expect(stored()).toBeNull();
      });
    });

    it('SPW-59 keeps its record when it is then answered not_found', async () => {
      await sendAgain(() => problem(404, 'not_found'));
      expect(await said()).toHaveTextContent(/not yet known/);
      expect(stored()).not.toBeNull();
    });

    it('SPW-59 SPW-77 that is lost again keeps its record and the focus, and can be pressed again', async () => {
      const sent = await sendAgain(() => HttpResponse.error());
      expect(await said()).toHaveTextContent(/not yet known/);
      expect(stored()).not.toBeNull();
      expect(await again()).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(sent).toHaveLength(3);
      });
    });
  });

  it('SPW-59 after a reload sends the recorded choice when asked, and not before', async () => {
    const command = {
      kind: 'choose',
      passage: 1,
      option: 0,
      maximum: '11000',
    };
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({ storyId: STORY, command }),
    );
    serve();
    const sent = servePost(CHOICE, accepted);
    renderNow();
    expect(
      await screen.findByRole('button', { name: 'Send it again' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Unconfirmed request' }),
    ).toHaveTextContent('Sending it again cannot start it twice.');
    expect(sent).toHaveLength(0);
    await press('Send it again');
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(sent.map((call) => call.body)).toEqual([
      { option: 0, maximum: '11000' },
    ]);
  });

  it('SPW-60 the words that the choice was received can also be seen', async () => {
    let current = view(first);
    serve(() => current);
    servePost(CHOICE, () => {
      current = view(
        { ...first, chosen: 0 },
        { continuation: writing.continuation },
      );
      return accepted();
    });
    renderNow();
    await press();
    await waitFor(() => {
      expect(announced()).toHaveTextContent('Your choice was received.');
    });
    expect(screen.getAllByText(/Your choice was received/)).toHaveLength(2);
  });

  // Not built: the pressed option goes with its passage, and the focus with it.
  it.fails(
    'SPW-78 the focus stays in the story when the next passage takes the chosen option away',
    async () => {
      let current = view(first);
      serve(() => current);
      servePost(CHOICE, () => {
        current = view(passage(2, 'The tide returns.'));
        return accepted();
      });
      renderNow();
      await press();
      expect(await screen.findByText('The tide returns.')).toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
    },
  );

  it.fails(
    'SPW-78 the focus stays in the story when a retry is accepted',
    async () => {
      let current = failedStep;
      serve(() => current);
      servePost(`attempts/${uuid(8)}/retry`, () => {
        current = view(null, { continuation: writing.continuation });
        return accepted();
      });
      renderNow();
      await press('Try this step again');
      expect(
        await screen.findByText('The Storyteller is drafting.'),
      ).toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
    },
  );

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
  it('SPW-48 SPW-54 reads the current story again while its illustration is pending, and the image moves neither text nor options', async () => {
    // Real time keeps passing, so the screen settles; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current = illustrated({ state: 'pending' });
    serve(() => current);
    renderNow();
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    current = illustrated({ state: 'shown', width: 64, height: 32 });
    await act(() => vi.advanceTimersByTimeAsync(4000));
    const image = await screen.findByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(isAfter(image, option('Walk away'))).toBe(true);
    expect(screen.queryByText('Illustration pending')).not.toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  it('SPW-14 SPW-47 SPW-74 offers an illustration without an amount and sends the reported maximum once, then reads the story again', async () => {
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

it.todo(
  'SPW-87 before the story begins its page shows the setup being written, failed or ready',
);
it.todo(
  'SPW-88 a ready setup leads to its documents and offers the first passage',
);
it.todo(
  'SPW-97 the page offers exactly the commands that the story view offers',
);
it.todo(
  'SPW-91 a new setup is offered wherever it is possible, also after a failed one, and says that it uses the allowance',
);
it.todo('SPW-92 an open decision offers to keep, to write anew and to undo');
it.todo(
  'SPW-93 a command that has to wait cannot be pressed, stays reachable and names its reason',
);
it.todo(
  'SPW-94 the present setup stays while another is written and after it failed',
);
it.todo(
  'SPW-89 who may play changes the Story Prompt within the bounds of a start, and it is sent only when saved',
);
it.todo('SPW-98 with a change that is not saved every other command waits');
it.todo(
  'SPW-90 a change that is not saved stays through reads and failures, and leaving asks first',
);
it.todo(
  'SPW-99 a Story Prompt that was changed elsewhere is not overwritten, and both texts are shown',
);
it.todo(
  'SPW-100 a save or a kept setup without an answer can be sent again and leaves no record',
);
it.todo(
  'SPW-95 another setup and the first passage go out once, are recorded, and are settled by a later view',
);
it.todo(
  'SPW-96 each refusal before the story begins says what is so and what helps',
);
it.todo(
  'SPW-101 a setup being written is followed like a passage being written',
);
it.todo(
  'SPW-102 a screen reader is told what became of a setup, and the focus is never lost',
);
