import { focusManager, onlineManager, useQuery } from '@tanstack/react-query';
import { act } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryView } from '@offscreen/story-play/schemas';
import { useStoryEvents } from '../src/live/use-story-events';
import { storyViewOptions } from '../src/queries';
import {
  API,
  FakeEventSource,
  OWNER,
  problem,
  publication,
  renderWithQuery,
  STORY,
  uuid,
  view,
} from './fixtures';
import { server } from './server';

const READY = {
  type: 'ready',
  protocol: 1,
  tier: 'player',
  owner: OWNER,
  storyId: STORY,
};

const passage = publication(1, 'The tide turns.');
const writing = view('a', passage, { phase: 'writing', actions: {} });

let reads = 0;
let answer: () => Response;
const respond = (body: StoryView) => () => HttpResponse.json(body);

function Probe({ initial }: { initial: StoryView }) {
  const story = useQuery(storyViewOptions(OWNER, STORY, initial));
  const connection = useStoryEvents({ storyId: STORY, ownerTag: OWNER });
  return (
    <p>
      {connection}{' '}
      {story.data?.kind === 'story'
        ? story.data.view.publication?.paragraphs[0]?.text
        : 'refused'}
    </p>
  );
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function open(initial: StoryView) {
  answer = respond(initial);
  const result = renderWithQuery(<Probe initial={initial} />);
  const source = FakeEventSource.opened[0];
  if (!source) {
    throw new Error('no stream opened');
  }
  return { ...result, source };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.stubGlobal('EventSource', FakeEventSource);
  FakeEventSource.opened = [];
  reads = 0;
  server.use(
    http.get(API, () => {
      reads += 1;
      return answer();
    }),
  );
});

afterEach(() => {
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('player stream', () => {
  it('SPW-26 opens one stream with the owner tag and reads again on a phase hint', async () => {
    const { source, container, unmount } = open(writing);
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(source.url).toBe(`/api/stories/${STORY}/events?owner=${OWNER}`);

    source.send(READY, 'ready');
    source.send({ type: 'heartbeat' });
    await advance(30_000);
    expect(container).toHaveTextContent('live');
    expect(reads).toBe(0);

    source.send({ type: 'phase', phase: 'writing' }, 'phase');
    await advance(0);
    expect(reads).toBe(1);

    unmount();
    expect(source.closed).toBe(true);
  });

  it.each([
    ['another owner', { ...READY, owner: 'v1.other.tag' }],
    ['another story', { ...READY, storyId: uuid(9) }],
    ['another protocol', { ...READY, protocol: 2 }],
    ['another tier', { ...READY, tier: 'developer' }],
    ['a phase before ready', { type: 'phase', phase: 'writing' }],
  ])(
    'SPW-26 closes on %s and falls back to a guarded GET',
    async (...[, first]) => {
      const { source, container } = open(view('a', passage));
      source.send(first);
      await advance(0);
      expect(source.closed).toBe(true);
      expect(container).toHaveTextContent('unavailable');
      expect(reads).toBe(1);

      source.send({ type: 'phase', phase: 'writing' });
      await advance(30_000);
      expect(reads).toBe(1);
    },
  );

  it('SPW-25 SPW-26 treats a transport error as loss only: one GET, passage kept, stream kept', async () => {
    const { source, container } = open(view('a', passage));
    source.send(READY);
    source.fail();
    source.fail();
    await advance(30_000);
    expect(reads).toBe(1);
    expect(source.closed).toBe(false);
    expect(container).toHaveTextContent('unavailable The tide turns.');

    // The reconnect must be accepted again before its hints count.
    source.send(READY);
    expect(container).toHaveTextContent('live');
  });

  it('SPW-24 closes the stream once the story is refused', async () => {
    const { source, container } = open(writing);
    answer = () => problem(404, 'story_not_found');
    source.fail();
    await advance(30_000);
    expect(container).toHaveTextContent('refused');
    expect(source.closed).toBe(true);
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(reads).toBe(1);
  });
});

describe('polling fallback', () => {
  it('SPW-26 polls every 2 s without a stream and stops at a terminal phase', async () => {
    open(writing);
    await advance(2_000);
    await advance(2_000);
    expect(reads).toBe(2);

    answer = respond(view('b', passage));
    await advance(2_000);
    expect(reads).toBe(3);
    await advance(30_000);
    expect(reads).toBe(3);
  });

  it('SPW-26 reads a held story at backing-off intervals while hints are lost', async () => {
    open(view('a', passage, { phase: 'held', actions: {} }));
    await advance(2_000);
    expect(reads).toBe(1);
    await advance(4_900);
    expect(reads).toBe(1);
    await advance(100);
    expect(reads).toBe(2);
    await advance(10_000);
    expect(reads).toBe(3);
    await advance(29_900);
    expect(reads).toBe(3);
    await advance(100);
    expect(reads).toBe(4);
    await advance(30_000);
    expect(reads).toBe(5);

    // A change of state starts again at the shortest interval.
    answer = respond(view('b', passage, { phase: 'held', actions: {} }));
    await advance(30_000);
    expect(reads).toBe(6);
    await advance(2_000);
    expect(reads).toBe(7);

    answer = respond(view('c', passage));
    await advance(5_000);
    expect(reads).toBe(8);
    await advance(60_000);
    expect(reads).toBe(8);
  });

  it('SPW-26 does not poll for a command the story has not acknowledged', async () => {
    window.sessionStorage.setItem(
      `offscreen.command.${OWNER}.${STORY}`,
      JSON.stringify({ operationId: uuid(5) }),
    );
    open(view('a', passage));
    await advance(30_000);
    expect(reads).toBe(0);
  });

  it('SPW-26 stops in a hidden tab and offline', async () => {
    const { client, unmount } = open(writing);
    focusManager.setFocused(false);
    await advance(30_000);
    expect(reads).toBe(0);

    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    await advance(30_000);
    expect(reads).toBe(0);
    // A paused read must not resume into the next test.
    unmount();
    client.clear();
  });

  it('SPW-26 backs off 2, 5, 10 s on failures and returns to 2 s on success', async () => {
    open(writing);
    answer = () => HttpResponse.json({});
    await advance(2_000);
    expect(reads).toBe(1);
    await advance(4_900);
    expect(reads).toBe(1);
    await advance(100);
    expect(reads).toBe(2);
    await advance(9_900);
    expect(reads).toBe(2);
    await advance(100);
    expect(reads).toBe(3);

    answer = respond(writing);
    await advance(10_000);
    expect(reads).toBe(4);
    await advance(2_000);
    expect(reads).toBe(5);
  });

  it('SPW-26 stops when the session is refused', async () => {
    open(writing);
    answer = () => problem(401, 'unauthenticated');
    await advance(2_000);
    await advance(30_000);
    expect(reads).toBe(1);
  });
});
