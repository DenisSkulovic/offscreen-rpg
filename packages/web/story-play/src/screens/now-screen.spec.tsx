import { scopedQueryClient } from '@offscreen/authn-web/testing';
import type {
  Passage,
  StoryPrompts,
  StoryView,
} from '@offscreen/story-play/schemas';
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
import {
  navigate,
  onLeaveQuestion,
  WithRouter,
} from '../../test/fixtures/router';
import { renderWithQuery } from '../../test/fixtures/render';
import {
  accepted,
  API,
  baseOf,
  CAVE,
  looks,
  OWNER,
  passage,
  problem,
  RECORD,
  SNOW,
  STORY,
  surroundings,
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
    retry: { attemptId: uuid(8) },
  },
});

const serve = (read: () => StoryView | Response = () => view(first)) =>
  serveStory(read);
const pictured = (picture: NonNullable<Passage['pictures']>[number]) =>
  view({ ...first, pictures: [picture] });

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

  it('SPW-14 states no limit that the server did not send', async () => {
    serve(() => view(first));
    renderNow();
    expect(
      await screen.findByRole('button', { name: 'Open the door' }),
    ).toBeEnabled();
    expect(document.body).not.toHaveTextContent(/limit|allowance|maximum|\$/i);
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
      problem(503, 'writing_paused'),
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
    expect(await said()).toHaveTextContent('Writing is paused for now.');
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
          retry: { attemptId },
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

describe('Now: the surroundings', () => {
  const inCave = { ...first, scene: CAVE };
  const inSnow = { ...passage(2, 'The tide returns.'), scene: SNOW };

  async function arrives(read: () => void) {
    await streamOpens();
    read();
    openStream().send({ storyId: STORY });
  }

  it('SPW-57 SPW-116 has the look of the current passage, hidden and out of reach', async () => {
    serve(() => view(inCave));
    renderNow();
    await screen.findByText(TEXT);
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
    expect(surroundings()).toHaveAttribute('aria-hidden', 'true');
    expect(surroundings()).toHaveClass('pointer-events-none');
    expect(surroundings()?.querySelector('a, button, [tabindex]')).toBeNull();
    expect(surroundings()).toHaveTextContent('');
  });

  it('SPW-57 has no surroundings where the look is neutral', async () => {
    serve();
    renderNow();
    await screen.findByText(TEXT);
    expect(surroundings()).toBeNull();
  });

  it('SPW-105 keeps the passage, its options and the messages on an opaque surface beside them', async () => {
    serve(() => view(inCave));
    renderNow();
    await screen.findByText(TEXT);
    const sheet = screen.getByRole('article').closest('.bg-background');
    expect(sheet).toContainElement(option());
    expect(sheet).toContainElement(announced() ?? null);
    expect(sheet).not.toContainElement(surroundings());
    expect(surroundings()?.contains(sheet)).toBe(false);
  });

  it('SPW-106 SPW-108 SPW-109 keeps the look until the reader comes to the new passage, then fades only the new one in', async () => {
    vi.spyOn(
      HTMLHeadingElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue(new DOMRect(0, -500));
    let current = view(inCave);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    expect(looks()[0]?.className).not.toContain('animate-in');
    await arrives(() => {
      current = view(inSnow);
    });
    const offer = await screen.findByRole('button', {
      name: 'Read new passage',
    });
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
    await userEvent.click(offer);
    expect(looks().map(baseOf)).toEqual([CAVE.base, SNOW.base]);
    expect(looks()[0]?.className).not.toContain('animate-in');
    expect(looks()[1]).toHaveClass(
      'motion-safe:animate-in',
      'motion-safe:fade-in',
      'duration-400',
    );
  });

  it('SPW-106 changes the look with a passage that is in view', async () => {
    let current = view(inCave);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await arrives(() => {
      current = view(inSnow);
    });
    await screen.findByText('The tide returns.');
    expect(looks().map(baseOf).at(-1)).toBe(SNOW.base);
  });

  it('SPW-57 SPW-108 fades to a neutral look, which shows none of the scene before', async () => {
    let current = view(inCave);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await arrives(() => {
      current = view(passage(2, 'The tide returns.'));
    });
    await screen.findByText('The tide returns.');
    expect(looks().at(-1)).toHaveClass('bg-background');
    expect(looks().at(-1)).toBeEmptyDOMElement();
  });

  it('SPW-107 keeps the last look while the next passage is written and after that failed', async () => {
    let current = view(inCave);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await arrives(() => {
      current = view(inCave, {
        continuation: { state: 'writing', activity: 'drafting' },
      });
    });
    await screen.findByRole('region', { name: 'The next passage' });
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
    openStream().send({ storyId: STORY });
    current = view(inCave, {
      continuation: { state: 'failed', reason: 'deadline' },
    });
    openStream().send({ storyId: STORY });
    await screen.findAllByText(/the story is unchanged/);
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
  });

  it('SPW-110 has no surroundings in forced colors or with art off', async () => {
    serve(() => view(inCave));
    renderNow();
    await screen.findByText(TEXT);
    expect(surroundings()).toHaveAttribute('data-scenery');
    expect(surroundings()).toHaveClass('forced-colors:hidden');
    expect(surroundings()).not.toContainElement(screen.getByRole('article'));
  });
});

describe('Now: choosing', () => {
  it('SPW-5 SPW-8 SPW-9 records the choice, then sends it once', async () => {
    serve();
    const sent = servePost(CHOICE, accepted);
    renderNow();
    await press('Walk away');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.url).toBe(`${API}/passages/1/choice`);
    expect(sent[0]?.body).toEqual({ option: 1 });
    expect(JSON.parse(sent[0]?.stored ?? 'null')).toEqual({
      storyId: STORY,
      command: { kind: 'choose', passage: 1, option: 1 },
    });
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
  });

  it('SPW-13 SPW-16 a refused choice says why at the option pressed, clears the record, and can be made again', async () => {
    serve();
    const sent = servePost(CHOICE, () => problem(503, 'writing_paused'));
    renderNow();
    await press();
    const refusal = await said();
    expect(refusal).toHaveTextContent(
      'Writing is paused for now. Nothing was started.',
    );
    expect(option().closest('li')).toContainElement(refusal);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(stored()).toBeNull();
    await press();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it('SPW-133 a choice refused while three passages are written says to wait, and can be made again', async () => {
    serve();
    const sent = servePost(CHOICE, () => problem(409, 'steps_running'));
    renderNow();
    await press();
    expect(await said()).toHaveTextContent(
      'Three passages are already being written. Wait until one of them is finished. Nothing was started.',
    );
    await press();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it('SPW-135 a choice refused for the allowance says that it is used up', async () => {
    serve();
    servePost(CHOICE, () => problem(402, 'allowance_used_up'));
    renderNow();
    await press();
    expect(await said()).toHaveTextContent(
      'Your allowance is used up. Nothing was started.',
    );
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
    const command = { kind: 'retry', attemptId: uuid(8) };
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
    serve();
    renderNow();
    expect(await said()).toHaveTextContent(/cannot read its record/);
    expect(option()).toBeDisabled();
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
        command: { kind: 'choose', passage: 1, option: 0 },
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
      let arrives = false;
      serve(() => view(first));
      const sent = servePost(CHOICE, () =>
        arrives ? answer() : HttpResponse.error(),
      );
      renderNow();
      await press();
      expect(await said()).toHaveTextContent(/not yet known/);
      arrives = true;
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

    it('SPW-59 leaves once more unchanged and settles', async () => {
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
    expect(sent.map((call) => call.body)).toEqual([{ option: 0 }]);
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

  it('SPW-78 the focus stays in the story when a retry is accepted', async () => {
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
  });

  it('SPW-44 SPW-17 before passage 1 shows the opening step, and retries a failed one with its attempt', async () => {
    serve(() => failedStep);
    const sent = servePost(`attempts/${uuid(8)}/retry`, accepted);
    renderNow();
    expect(await screen.findByText(/ran out of time/)).toBeInTheDocument();
    await press('Try this step again');
    await waitFor(() => {
      expect(sent.map((call) => call.body)).toEqual([{}]);
    });
  });
});

describe('Now: pictures', () => {
  it('SPW-48 reads the current story again while a picture of it is being drawn, and then shows it', async () => {
    // Real time keeps passing, so the screen settles; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gate = { number: 1, shape: 'square', title: 'The gate' } as const;
    let current = pictured({ ...gate, state: 'pending', askedMsAgo: 0 });
    serve(() => current);
    renderNow();
    expect(await screen.findByText(/Being drawn/)).toBeVisible();
    current = pictured({ ...gate, state: 'shown' });
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(
      await screen.findByRole('img', { name: 'Illustration of passage 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Being drawn/)).not.toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });
});

/** The revision of the Story Prompt that the view gives with each paid command. */
const revision = 3;
const another = { stepId: uuid(2), revision };
const begin = { setup: 1, revision };

/** A story that has not begun: by default its first setup is ready for a participant who may play. */
const unbegun = ({
  current = 1,
  decisionOpen = false,
  commands = { requestSetup: another, beginStory: begin },
  continuation = null,
}: Partial<NonNullable<StoryView['setup']>> & {
  continuation?: StoryView['continuation'];
} = {}) =>
  view(null, {
    continuation,
    setup: { current, decisionOpen, commands },
  });
const settingUp = (current: number | null) =>
  unbegun({
    current,
    commands: {},
    continuation: { state: 'writing', activity: 'submitting' },
  });
const failedSetup = (
  retry?: { attemptId: string },
  current: number | null = null,
) =>
  unbegun({
    current,
    commands: { requestSetup: another },
    continuation: {
      state: 'failed',
      reason: 'deadline',
      ...(retry && { retry }),
    },
  });
const retry = { attemptId: uuid(8) };

const SETUP = `steps/${uuid(2)}/setup`;
const BEGIN = 'setups/1/first-passage';
const setupRegion = () => screen.findByRole('region', { name: 'Setup' });
const firstPassage = () => option('Write the first passage');
const button = (name: string) => screen.queryByRole('button', { name });

const PROMPT = 'A lamp by the sea.';
const FIRST_PROMPTS: StoryPrompts = {
  current: { revision: 1, prompt: PROMPT },
};

/** The Story Prompts that the story of the case answers; 404 where the reader may not play. */
let prompts: () => StoryPrompts | Response;

function serveSetup(read: () => StoryView | Response) {
  prompts = () => FIRST_PROMPTS;
  server.use(
    http.get(`${API}/passages/0/library`, () => HttpResponse.json({})),
    http.get(`${API}/prompts`, () => {
      const answer = prompts();
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );
  return serve(read);
}

describe('Now: before the story begins', () => {
  it('SPW-87 SPW-25 says what the Storyteller does while the setup is written, and offers no command', async () => {
    serveSetup(() => settingUp(null));
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent('The Storyteller is finishing the setup.');
    expect(announced()).toHaveTextContent('The setup is being written.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Read the setup' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-87 SPW-88 SPW-91 SPW-14 a ready setup waits, leads to its documents and offers both ways on', async () => {
    serveSetup(() => unbegun());
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent(
      'The setup is ready. Nothing goes on by itself.',
    );
    expect(announced()).toHaveTextContent('The setup is ready.');
    expect(
      await within(region).findByRole('link', { name: 'Read the setup' }),
    ).toHaveAttribute('href', `/stories/${STORY}/archive?passage=0`);
    expect(firstPassage()).toBeEnabled();
    expect(option('Write a new setup')).toHaveAccessibleDescription(
      'It uses your allowance and takes the place of this one.',
    );
    expect(document.body).not.toHaveTextContent(/\$|7000|9000/);
  });

  it('SPW-97 whoever may only read sees the state and the documents, and no command', async () => {
    serveSetup(() => unbegun({ commands: {} }));
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent('The setup is ready.');
    await within(region).findByRole('link', { name: 'Read the setup' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-87 a failed setup gives its reason and its retry', async () => {
    serveSetup(() => failedSetup(retry));
    const sent = servePost(`attempts/${uuid(8)}/retry`, accepted);
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent(
      'The setup could not be written. The Storyteller ran out of time.',
    );
    expect(region).not.toHaveTextContent('the story is unchanged');
    expect(option('Write a new setup')).toHaveAccessibleDescription(
      'It uses your allowance.',
    );
    await press('Try this step again');
    await waitFor(() => {
      expect(sent.map(({ body }) => body)).toEqual([{}]);
    });
  });

  it('SPW-91 SPW-94 says why a failed setup cannot be retried, and that the present one stays', async () => {
    serveSetup(() => failedSetup(undefined, 1));
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent(
      'The Story Prompt has changed, so this setup cannot be tried again.',
    );
    expect(region).toHaveTextContent('The present setup stays.');
    await within(region).findByRole('link', { name: 'Read the setup' });
  });

  it('SPW-94 SPW-101 while another setup is written the present one stays, until the new one is read', async () => {
    let read = settingUp(1);
    serveSetup(() => read);
    renderNow();
    const region = await setupRegion();
    expect(region).toHaveTextContent('The present setup stays.');
    await within(region).findByRole('link', { name: 'Read the setup' });
    await streamOpens();
    read = unbegun({ current: 2 });
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(announced()).toHaveTextContent('The setup is ready.');
    });
    expect(region).not.toHaveTextContent('The present setup stays.');
  });

  it('SPW-93 SPW-102 an open decision keeps the first passage waiting, with its reason, and is told', async () => {
    serveSetup(() =>
      unbegun({ decisionOpen: true, commands: { requestSetup: another } }),
    );
    const sent = servePost(BEGIN, accepted);
    renderNow();
    await setupRegion();
    expect(firstPassage()).toHaveAttribute('aria-disabled', 'true');
    expect(firstPassage()).toHaveAccessibleDescription(
      'The Story Prompt has changed since the setup was written.',
    );
    firstPassage().focus();
    expect(firstPassage()).toHaveFocus();
    await userEvent.click(firstPassage());
    expect(sent).toHaveLength(0);
    expect(announced()).toHaveTextContent(
      'The Story Prompt has changed since the setup was written.',
    );
  });

  it.each([
    ['a ready setup', null, 'The setup is ready.'],
    [
      'a failed setup',
      { state: 'failed', reason: 'deadline' } as const,
      'The present setup stays.',
    ],
  ])(
    'SPW-102 a decision that opens or closes after %s is told',
    async (_name, continuation, closed) => {
      const open = unbegun({
        continuation,
        decisionOpen: true,
        commands: { requestSetup: another },
      });
      let read = unbegun({ continuation });
      serveSetup(() => read);
      renderNow();
      await setupRegion();
      await streamOpens();
      for (const [next, words] of [
        [open, 'The Story Prompt has changed since the setup was written.'],
        [unbegun({ continuation }), closed],
      ] as const) {
        read = next;
        openStream().send({ storyId: STORY });
        await waitFor(() => {
          expect(announced()).toHaveTextContent(words);
        });
      }
    },
  );

  it('SPW-102 who sees no decision is told none', async () => {
    serveSetup(() => unbegun({ decisionOpen: true, commands: {} }));
    renderNow();
    await setupRegion();
    expect(announced()).toHaveTextContent('The setup is ready.');
    expect(document.body).not.toHaveTextContent(/Story Prompt/);
  });

  it.each([
    ['Write a new setup', SETUP, { kind: 'setup', stepId: uuid(2) }],
    ['Write the first passage', BEGIN, { kind: 'begin', setup: 1 }],
  ])(
    'SPW-95 SPW-102 %s goes out once, recorded before it leaves, and the focus goes to what took its place',
    async (name, path, named) => {
      let read = unbegun();
      serveSetup(() => read);
      const answer = held(accepted);
      const sent = servePost(path, answer.respond);
      renderNow();
      await press(name);
      await userEvent.click(option(name));
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(sent[0]?.body).toEqual({ revision: 3 });
      expect(JSON.parse(sent[0]?.stored ?? '')).toEqual({
        storyId: STORY,
        command: { ...named, revision: 3 },
      });
      expect(option(name)).toHaveFocus();
      read =
        path === SETUP
          ? settingUp(1)
          : view(null, {
              continuation: { state: 'writing', activity: 'drafting' },
            });
      answer.release();
      await waitFor(() => {
        expect(button(name)).not.toBeInTheDocument();
      });
      expect(stored()).toBeNull();
      expect(document.body).not.toHaveFocus();
      expect(sent).toHaveLength(1);
    },
  );

  it('SPW-95 a record that survived a reload is not sent again, and a later setup step settles it', async () => {
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({
        storyId: STORY,
        command: {
          kind: 'setup',
          stepId: uuid(2),
          revision: 3,
        },
      }),
    );
    let read = unbegun();
    serveSetup(() => read);
    const sent = servePost(SETUP, accepted);
    renderNow();
    await screen.findByRole('region', { name: 'Unconfirmed request' });
    expect(option('Write a new setup')).toBeDisabled();
    expect(firstPassage()).toBeDisabled();
    read = unbegun({
      current: 2,
      commands: { requestSetup: { ...another, stepId: uuid(3) } },
    });
    await press('Check status');
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['being_written', 'A setup is being written, so nothing was started.'],
    [
      'decision_open',
      'The Story Prompt has changed since the setup was written, so nothing was started. Keep this setup, write a new one or undo your change.',
    ],
  ])(
    'SPW-96 a refusal %s says what is so and reads the story again',
    async (code, words) => {
      const story = serveSetup(() => unbegun());
      servePost(BEGIN, () => problem(409, code));
      renderNow();
      await press('Write the first passage');
      expect(await said()).toHaveTextContent(words);
      expect(story.reads).toBeGreaterThan(1);
      expect(stored()).toBeNull();
    },
  );

  it.each([
    ['Write a new setup', SETUP],
    ['Write the first passage', BEGIN],
  ])(
    'SPW-96 %s refused as out of date says that the story or its prompt has changed',
    async (name, path) => {
      const story = serveSetup(() => unbegun());
      servePost(path, () => problem(409, 'out_of_date'));
      renderNow();
      await press(name);
      expect(await said()).toHaveTextContent(
        'The story or its Story Prompt has changed, so nothing was started. Check it and try again.',
      );
      expect(story.reads).toBeGreaterThan(1);
      expect(stored()).toBeNull();
    },
  );

  it.each([
    ['with a retry', retry],
    ['without one', undefined],
  ])(
    'SPW-80 SPW-102 a setup that fails while the page is open is told once, %s',
    async (_name, again) => {
      let read = settingUp(null);
      serveSetup(() => read);
      renderNow();
      await setupRegion();
      await streamOpens();
      expect(announcedFailure()).toBeEmptyDOMElement();
      read = failedSetup(again);
      openStream().send({ storyId: STORY });
      await waitFor(() => {
        expect(announcedFailure()).toHaveTextContent(
          'The setup could not be written.',
        );
      });
      const told = announcedFailure()?.firstElementChild;
      read = failedSetup();
      openStream().send({ storyId: STORY });
      await waitFor(() => {
        expect(button('Try this step again')).not.toBeInTheDocument();
      });
      expect(announcedFailure()?.firstElementChild).toBe(told);
    },
  );
});

const KEEP = 'setups/1/keep';
const PROMPT_PATH = 'prompt';
const MINE = 'A lamp by the sea, and a boat.';
const THEIRS = 'A tower in the hills.';
const HELD = 'Save or discard your change first.';

const promptField = () =>
  screen.findByRole('textbox', { name: 'Story Prompt' });
const fieldNow = () => screen.getByRole('textbox', { name: 'Story Prompt' });

async function change(text: string) {
  await userEvent.clear(await promptField());
  await userEvent.paste(text);
}

const saved = () => HttpResponse.json({ revision: 2 });
const kept = () => HttpResponse.json({ setup: 1 });

/** The view while the changed prompt leaves a decision open. */
const open = () =>
  unbegun({
    decisionOpen: true,
    commands: {
      requestSetup: another,
      changePrompt: { revision: 2 },
      keepSetup: { setup: 1, revision: 2 },
    },
  });
const openPrompts: StoryPrompts = {
  current: { revision: 2, prompt: MINE },
  earlier: { revision: 1, prompt: PROMPT },
};
const ready = () =>
  unbegun({
    commands: {
      requestSetup: another,
      changePrompt: { revision: 1 },
      beginStory: begin,
    },
  });

function leave() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function reread() {
  openStream().send({ storyId: STORY });
}

describe('Now: the Story Prompt before the story begins', () => {
  it('SPW-89 who may play sees the prompt and it is sent only when saved, with its revision', async () => {
    serveSetup(ready);
    const sent = servePost(PROMPT_PATH, saved);
    renderNow();
    expect(await promptField()).toHaveValue(PROMPT);
    expect(button('Save change')).not.toBeInTheDocument();
    await change(MINE);
    expect(option('Save change')).toHaveAccessibleDescription(
      'Saving starts nothing.',
    );
    expect(sent).toHaveLength(0);
    await press('Save change');
    await waitFor(() => {
      expect(sent.map(({ body }) => body)).toEqual([
        { revision: 1, prompt: MINE },
      ]);
    });
  });

  it.each([
    ['  ', 'Write what your story is about, then begin.'],
    ['a'.repeat(24_001), 'This is too long to begin.'],
  ])(
    'SPW-89 a text that no story can begin from is not sent and the field says why',
    async (text, words) => {
      serveSetup(ready);
      const sent = servePost(PROMPT_PATH, saved);
      renderNow();
      await change(text);
      await press('Save change');
      expect(fieldNow()).toHaveAccessibleDescription(
        expect.stringContaining(words),
      );
      expect(fieldNow()).toBeInvalid();
      expect(fieldNow()).toHaveFocus();
      expect(sent).toHaveLength(0);
    },
  );

  it('SPW-89 SPW-97 who may only read is shown no prompt', async () => {
    serveSetup(() => unbegun({ commands: {} }));
    prompts = () => problem(404, 'not_found');
    renderNow();
    await setupRegion();
    await within(await setupRegion()).findByRole('link', {
      name: 'Read the setup',
    });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SPW-98 SPW-93 with a change that is not saved every other command waits, until it is discarded', async () => {
    serveSetup(() => ({
      ...failedSetup(retry, 1),
      setup: ready().setup,
    }));
    const begun = servePost(BEGIN, accepted);
    renderNow();
    await change(MINE);
    for (const name of [
      'Try this step again',
      'Write the first passage',
      'Write a new setup',
    ]) {
      expect(option(name)).toHaveAttribute('aria-disabled', 'true');
      expect(option(name)).toHaveAccessibleDescription(
        expect.stringContaining(HELD),
      );
    }
    await userEvent.click(firstPassage());
    expect(begun).toHaveLength(0);
    await userEvent.click(option('Discard my change'));
    expect(fieldNow()).toHaveValue(PROMPT);
    expect(fieldNow()).toHaveFocus();
    expect(firstPassage()).toBeEnabled();
    expect(button('Save change')).not.toBeInTheDocument();
  });

  it('SPW-98 an unconfirmed command is not sent again over a change that is not saved', async () => {
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({
        storyId: STORY,
        command: { kind: 'begin', setup: 1, revision: 3 },
      }),
    );
    serveSetup(ready);
    const sent = servePost(BEGIN, accepted);
    renderNow();
    await change(MINE);
    const again = option('Send it again');
    expect(again).toHaveAttribute('aria-disabled', 'true');
    expect(again).toHaveAccessibleDescription(HELD);
    await userEvent.click(again);
    expect(sent).toHaveLength(0);
  });

  it('SPW-92 SPW-102 after a saved change the page offers to keep, write anew or undo, and the first passage waits', async () => {
    let read = ready();
    serveSetup(() => read);
    const sent = servePost(PROMPT_PATH, () => {
      read = open();
      prompts = () => openPrompts;
      return saved();
    });
    renderNow();
    await change(MINE);
    await press('Save change');
    await screen.findByRole('button', { name: 'Keep this setup' });
    expect(option('Write a new setup')).toBeEnabled();
    expect(option('Undo my change')).toBeEnabled();
    expect(button('Save change')).not.toBeInTheDocument();
    expect(firstPassage()).toHaveAccessibleDescription(
      'The Story Prompt has changed since the setup was written.',
    );
    expect(fieldNow()).toHaveValue(MINE);
    expect(announced()).toHaveTextContent(
      'The Story Prompt has changed since the setup was written.',
    );
    expect(screen.queryByText('Your change is saved.')).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
    expect(stored()).toBeNull();
    expect(leave()).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['Keep this setup', KEEP, { revision: 2 }, MINE],
    ['Undo my change', PROMPT_PATH, { revision: 2, prompt: PROMPT }, PROMPT],
  ])(
    'SPW-92 SPW-102 %s closes the decision, is told once and keeps the focus on the page',
    async (name, path, body, text) => {
      let read = open();
      serveSetup(() => read);
      prompts = () => openPrompts;
      const sent = servePost(path, () => {
        read = ready();
        prompts = () => ({
          current: { revision: path === KEEP ? 2 : 3, prompt: text },
        });
        return path === KEEP ? kept() : HttpResponse.json({ revision: 3 });
      });
      renderNow();
      await press(name);
      await waitFor(() => {
        expect(button(name)).not.toBeInTheDocument();
      });
      expect(sent.map((call) => call.body)).toEqual([body]);
      expect(fieldNow()).toHaveValue(text);
      expect(announced()).toHaveTextContent('The setup is ready.');
      expect(
        screen.queryByText('Your change is saved.'),
      ).not.toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
      expect(stored()).toBeNull();
    },
  );

  it('SPW-102 a save that changes no decision is told', async () => {
    let read = failedSetup(undefined);
    read = {
      ...read,
      setup: {
        current: null,
        decisionOpen: false,
        commands: { requestSetup: another, changePrompt: { revision: 1 } },
      },
    };
    serveSetup(() => read);
    servePost(PROMPT_PATH, () => {
      prompts = () => ({ current: { revision: 2, prompt: MINE } });
      return saved();
    });
    renderNow();
    await change(MINE);
    await press('Save change');
    expect(await screen.findByText('Your change is saved.')).toHaveAttribute(
      'role',
      'status',
    );
  });

  it('SPW-93 while a setup is being written a change can be typed, and saving it waits with the reason', async () => {
    serveSetup(() => settingUp(null));
    const sent = servePost(PROMPT_PATH, saved);
    renderNow();
    await change(MINE);
    const save = option('Save change');
    expect(save).toHaveAttribute('aria-disabled', 'true');
    expect(save).toHaveAccessibleDescription(
      expect.stringContaining('A setup is being written.'),
    );
    await userEvent.click(save);
    expect(sent).toHaveLength(0);
  });

  it('SPW-99 an own save that is read before its answer is not told as a change elsewhere', async () => {
    const failed = failedSetup();
    const at = (revision: number): StoryView => ({
      ...failed,
      setup: {
        current: null,
        decisionOpen: false,
        commands: { requestSetup: another, changePrompt: { revision } },
      },
    });
    let read = at(1);
    serveSetup(() => read);
    const answer = held(saved);
    const sent = servePost(PROMPT_PATH, answer.respond);
    renderNow();
    await streamOpens();
    await change(MINE);
    await press('Save change');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    read = at(2);
    let promptReads = 0;
    prompts = () => {
      promptReads += 1;
      return { current: { revision: 2, prompt: MINE } };
    };
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(promptReads).toBeGreaterThan(0);
    });
    // Time for what was read to reach the page, while the answer is still held.
    await expect(
      screen.findByText(/changed elsewhere/, undefined, { timeout: 300 }),
    ).rejects.toThrow();
    answer.release();
    expect(await screen.findByText('Your change is saved.')).toHaveAttribute(
      'role',
      'status',
    );
    expect(screen.queryByText(/changed elsewhere/)).not.toBeInTheDocument();
  });

  it('SPW-90 a change that is not saved stays through reads and failures, and leaving asks first', async () => {
    let read: StoryView | Response = ready();
    serveSetup(() => read);
    servePost(PROMPT_PATH, () => problem(409, 'being_written'));
    renderWithQuery(
      <WithRouter>
        <NowScreen storyId={STORY} ownerTag={OWNER} />
      </WithRouter>,
    );
    await promptField();
    expect(leave()).toBe(false);
    await change(MINE);
    expect(leave()).toBe(true);
    await press('Save change');
    await said();
    expect(fieldNow()).toHaveValue(MINE);
    await streamOpens();
    prompts = () => problem(500, 'internal_error');
    read = problem(500, 'internal_error');
    reread();
    await screen.findByText('The story could not be refreshed.');
    expect(fieldNow()).toHaveValue(MINE);
    const question = onLeaveQuestion(false);
    await userEvent.click(screen.getByRole('link', { name: 'Journal' }));
    expect(question).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('link', { name: 'Read the setup' }));
    expect(question).toHaveBeenCalledTimes(2);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('SPW-90 what is typed while a save is under way stays, and that save cannot be discarded or sent twice', async () => {
    serveSetup(ready);
    const answer = held(() => {
      prompts = () => ({ current: { revision: 2, prompt: MINE } });
      return saved();
    });
    const sent = servePost(PROMPT_PATH, answer.respond);
    renderNow();
    await change(MINE);
    await press('Save change');
    await userEvent.type(fieldNow(), '!');
    expect(option('Discard my change')).toBeDisabled();
    await userEvent.click(option('Save change'));
    answer.release();
    await waitFor(() => {
      expect(option('Discard my change')).toBeEnabled();
    });
    expect(sent).toHaveLength(1);
    expect(fieldNow()).toHaveValue(`${MINE}!`);
  });

  it('SPW-63 SPW-93 a prompt that could not be read again is told, and every command waits for it', async () => {
    let read = ready();
    serveSetup(() => read);
    const begun = servePost(BEGIN, accepted);
    renderNow();
    await promptField();
    await streamOpens();
    read = unbegun({
      commands: {
        requestSetup: another,
        changePrompt: { revision: 2 },
        beginStory: begin,
      },
    });
    prompts = () => problem(500, 'internal_error');
    reread();
    await screen.findByText('The Story Prompt could not be refreshed.');
    for (const name of ['Write the first passage', 'Write a new setup']) {
      expect(option(name)).toHaveAccessibleDescription(
        expect.stringContaining('The Story Prompt is not up to date yet.'),
      );
    }
    await userEvent.click(firstPassage());
    expect(begun).toHaveLength(0);
    prompts = () => ({ current: { revision: 2, prompt: THEIRS } });
    await press('Try again');
    await waitFor(() => {
      expect(firstPassage()).toBeEnabled();
    });
    expect(fieldNow()).toHaveValue(THEIRS);
  });

  it('SPW-99 SPW-100 a save without an answer that a later read shows done is forgotten, with its doubt', async () => {
    let read = ready();
    serveSetup(() => read);
    servePost(PROMPT_PATH, () => {
      prompts = () => problem(500, 'internal_error');
      return HttpResponse.error();
    });
    renderNow();
    await change(MINE);
    await streamOpens();
    await press('Save change');
    await screen.findByText(/not yet known whether your change was saved/);
    const at = (revision: number, prompt: string) => {
      read = unbegun({
        commands: {
          requestSetup: another,
          changePrompt: { revision },
          beginStory: begin,
        },
      });
      prompts = () => ({ current: { revision, prompt } });
      reread();
    };
    at(2, MINE);
    await waitFor(() => {
      expect(button('Discard my change')).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/not yet known/)).not.toBeInTheDocument();
    at(3, THEIRS);
    await waitFor(() => {
      expect(fieldNow()).toHaveValue(THEIRS);
    });
    expect(screen.queryByText(/changed elsewhere/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not yet known/)).not.toBeInTheDocument();
  });

  it('SPW-100 the doubt about a kept setup goes with its button', async () => {
    let read: StoryView | Response = open();
    serveSetup(() => read);
    prompts = () => openPrompts;
    servePost(KEEP, () => {
      read = problem(500, 'internal_error');
      return HttpResponse.error();
    });
    renderNow();
    await streamOpens();
    await press('Keep this setup');
    await screen.findByText(/not yet known whether the setup was kept/);
    read = ready();
    prompts = () => FIRST_PROMPTS;
    reread();
    await waitFor(() => {
      expect(button('Keep this setup')).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/not yet known/)).not.toBeInTheDocument();
  });

  it.each([
    ['Undo my change', PROMPT_PATH, 'Keep this setup'],
    ['Keep this setup', KEEP, 'Undo my change'],
  ])(
    'SPW-93 while %s is being sent the other commands wait',
    async (name, path, other) => {
      serveSetup(open);
      prompts = () => openPrompts;
      const answer = held(() => problem(409, 'out_of_date'));
      servePost(path, answer.respond);
      const setups = servePost(SETUP, accepted);
      renderNow();
      await press(name);
      for (const waiting of [other, 'Write a new setup']) {
        expect(option(waiting)).toHaveAttribute('aria-disabled', 'true');
        expect(option(waiting)).toHaveAccessibleDescription(
          expect.stringContaining('Your change is being sent.'),
        );
      }
      await userEvent.click(option('Write a new setup'));
      expect(setups).toHaveLength(0);
      answer.release();
      await waitFor(() => {
        expect(option('Write a new setup')).toBeEnabled();
      });
    },
  );

  it('SPW-90 the old text typed back while a save is under way stays when the save lands', async () => {
    let read = ready();
    serveSetup(() => read);
    const answer = held(() => {
      read = open();
      prompts = () => openPrompts;
      return saved();
    });
    servePost(PROMPT_PATH, answer.respond);
    renderNow();
    await change(MINE);
    await press('Save change');
    await change(PROMPT);
    answer.release();
    await screen.findByRole('button', { name: 'Keep this setup' });
    expect(fieldNow()).toHaveValue(PROMPT);
    expect(option('Save change')).toBeEnabled();
  });

  it('SPW-89 SPW-97 whoever may only read is not asked for the prompts', async () => {
    let asked = 0;
    serveSetup(() => unbegun({ commands: {} }));
    prompts = () => {
      asked += 1;
      return problem(404, 'not_found');
    };
    renderNow();
    await within(await setupRegion()).findByRole('link', {
      name: 'Read the setup',
    });
    await streamOpens();
    expect(asked).toBe(0);
  });

  it('SPW-90 a change stays on the page when the story begins elsewhere', async () => {
    let read = ready();
    serveSetup(() => read);
    renderNow();
    await change(MINE);
    await streamOpens();
    read = view(first);
    reread();
    expect(
      await screen.findByText(
        'The story has begun, so your change cannot be saved.',
      ),
    ).toBeInTheDocument();
    expect(fieldNow()).toHaveValue(MINE);
    expect(button('Save change')).not.toBeInTheDocument();
    await userEvent.click(option('Discard my change'));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(leave()).toBe(false);
  });

  it('SPW-99 a prompt changed elsewhere is shown beside the own text, and nothing is overwritten', async () => {
    let read = ready();
    serveSetup(() => read);
    const sent = servePost(PROMPT_PATH, () => {
      if (sent.length > 1) {
        return HttpResponse.json({ revision: 3 });
      }
      read = unbegun({
        commands: {
          requestSetup: another,
          changePrompt: { revision: 2 },
        },
      });
      prompts = () => ({ current: { revision: 2, prompt: THEIRS } });
      return problem(409, 'out_of_date');
    });
    renderNow();
    await change(MINE);
    await press('Save change');
    const alert = await said();
    expect(alert).toHaveTextContent(
      'The Story Prompt was changed elsewhere, so your text is not saved.',
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('figure', { name: 'Saved now' })).toHaveTextContent(
      THEIRS,
    );
    expect(fieldNow()).toHaveValue(MINE);
    expect(sent).toHaveLength(1);
    await press('Save my text instead');
    await waitFor(() => {
      expect(sent[1]?.body).toEqual({ revision: 2, prompt: MINE });
    });
  });

  it('SPW-100 a save without an answer reads the story again, leaves no record and can be pressed again', async () => {
    const story = serveSetup(ready);
    const sent = servePost(PROMPT_PATH, () => HttpResponse.error());
    renderNow();
    await change(MINE);
    await press('Save change');
    expect(await said()).toHaveTextContent(
      'It is not yet known whether your change was saved. You can save it again.',
    );
    expect(story.reads).toBeGreaterThan(1);
    expect(stored()).toBeNull();
    await press('Save change');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it('SPW-100 a save that the next read shows done says nothing of doubt', async () => {
    let read = ready();
    serveSetup(() => read);
    servePost(PROMPT_PATH, () => {
      read = open();
      prompts = () => openPrompts;
      return HttpResponse.error();
    });
    renderNow();
    await change(MINE);
    await press('Save change');
    await screen.findByRole('button', { name: 'Keep this setup' });
    expect(button('Save change')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SPW-100 a kept setup without an answer can be kept again', async () => {
    serveSetup(open);
    prompts = () => openPrompts;
    const sent = servePost(KEEP, () => HttpResponse.error());
    renderNow();
    await press('Keep this setup');
    expect(await said()).toHaveTextContent(
      'It is not yet known whether the setup was kept. You can keep it again.',
    );
    expect(stored()).toBeNull();
    await press('Keep this setup');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it.each([
    [
      'Keep this setup',
      KEEP,
      'setup_too_large',
      'This setup and your new Story Prompt are too large together, so it was not kept. Nothing was started. Shorten the Story Prompt or write a new setup.',
    ],
    [
      'Keep this setup',
      KEEP,
      'out_of_date',
      'The story or its Story Prompt has changed, so the setup was not kept. Nothing was started.',
    ],
    [
      'Undo my change',
      PROMPT_PATH,
      'being_written',
      'A setup is being written, so your change was not saved. Nothing was started. Save it when the setup is done.',
    ],
    [
      'Undo my change',
      PROMPT_PATH,
      'invalid_request',
      'The request was refused, so your change was not saved. Nothing was started.',
    ],
  ])(
    'SPW-96 %s refused says what is so, keeps the focus and reads the story again',
    async (name, path, code, words) => {
      const story = serveSetup(open);
      prompts = () => openPrompts;
      const status = code === 'invalid_request' ? 400 : 409;
      servePost(path, () => problem(status, code));
      renderNow();
      await press(name);
      expect(await said()).toHaveTextContent(words);
      expect(story.reads).toBeGreaterThan(1);
      expect(option(name)).toHaveFocus();
      expect(stored()).toBeNull();
    },
  );

  it('SPW-131 the end of the story is announced once, politely', async () => {
    let current = view(first);
    serve(() => current);
    renderNow();
    await screen.findByText(TEXT);
    await streamOpens();
    current = view(
      { ...passage(2, 'All is still.'), options: [], ends: true },
      { mayChoose: false },
    );

    openStream().send({ storyId: STORY });

    expect(await screen.findByText('All is still.')).toBeInTheDocument();
    expect(announced()).toHaveTextContent('The story has ended.');
    expect(
      screen
        .getAllByRole('status')
        .filter((region) => region.textContent.includes('has ended')),
    ).toEqual([announced()]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Now: coming back and the rest of the story', () => {
  it.todo('SPW-138 after a break a recap stands above the passage');
  it.todo('SPW-139 the recap has three to six sentences, each with its link');
  it.todo('SPW-140 a passage without a sentence is shown as a preview');
  it.todo('SPW-141 the recap never delays or moves the passage');
  it.todo('SPW-142 a passage counts as read once its page has shown it');
  it.todo('SPW-143 the details open where the story has some');
  it.todo('SPW-144 each detail links to its passages');
  it.todo('SPW-145 details that could not be read are not called unknown');
  it.todo('SPW-146 closing the details keeps the place of reading');
  it.todo('SPW-147 the menu offers what this story may adjust');
  it.todo('SPW-148 the menu says from when an adjustment holds');
});
