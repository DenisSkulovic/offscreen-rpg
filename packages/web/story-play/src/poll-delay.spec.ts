import type { Passage } from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import type { QueryState } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { passage, view } from '../test/fixtures/story';
import type { PassageRead, StorySnapshot } from './queries';
import { passagePollDelay, storyPollDelay } from './poll-delay';

const pending: Passage = {
  ...passage(1, 'x'),
  pictures: [
    {
      number: 1,
      shape: 'square',
      title: 'The gate',
      state: 'pending',
      askedMsAgo: 0,
    },
  ],
};
const writing: StorySnapshot = {
  kind: 'story',
  view: view(passage(1, 'x'), {
    continuation: { state: 'writing', activity: 'drafting' },
  }),
};

/** One query as TanStack Query hands it to `refetchInterval`, in the state the case sets. */
function query<T>(data: T | undefined) {
  const state: QueryState<T> = {
    data,
    dataUpdateCount: 1,
    dataUpdatedAt: 0,
    error: null,
    errorUpdateCount: 0,
    errorUpdatedAt: 0,
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchMeta: null,
    fetchStatus: 'idle',
    isInvalidated: false,
    status: 'success',
  };
  return {
    state,
    fail(error = new ApiError(503, 'unavailable')) {
      Object.assign(state, { status: 'error', error });
      state.errorUpdateCount += 1;
    },
    recover() {
      Object.assign(state, { status: 'success', error: null });
      state.dataUpdateCount += 1;
    },
  };
}

/** The wait without an open stream; `lateness` is the hook's share, for what SPW-65 leaves alone. */
const unconnected = (read: { state: QueryState<StorySnapshot> }) =>
  storyPollDelay(read, false, 1);

/** The waits before each of `count` reads that bring what the one before brought. */
function waits(read: ReturnType<typeof query<StorySnapshot>>, count: number) {
  return Array.from({ length: count }, () => {
    const wait = unconnected(read);
    read.recover();
    return wait;
  });
}

describe('poll delay', () => {
  beforeEach(() => {
    // The middle of the spread: every wait is its plain value.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  it('SPW-65 a passage being written is waited for 2, 3, 5 and then 10 s', () => {
    expect(waits(query(writing), 5)).toEqual([2000, 3000, 5000, 10000, 10000]);
  });

  it('SPW-65 each wait is up to a quarter shorter or longer, drawn anew after each read', () => {
    const read = query(writing);
    vi.mocked(Math.random).mockReturnValue(0);
    const shortest = unconnected(read);
    read.recover();
    vi.mocked(Math.random).mockReturnValue(1);
    expect([shortest, unconnected(read)]).toEqual([1500, 3750]);
  });

  it('SPW-65 the wait stays what it is until the next read, however often it is asked for', () => {
    const read = query(writing);
    vi.mocked(Math.random).mockReturnValueOnce(0).mockReturnValue(1);
    const first = [unconnected(read), unconnected(read), unconnected(read)];
    read.recover();
    expect([...first, unconnected(read)]).toEqual([1500, 1500, 1500, 3750]);
  });

  it('SPW-65 a changed view starts again with the first wait', () => {
    const read = query(writing);
    waits(read, 4);
    read.state.data = {
      kind: 'story',
      view: view(passage(1, 'x'), {
        continuation: { state: 'writing', activity: 'reading' },
      }),
    };
    expect(waits(read, 2)).toEqual([2000, 3000]);
  });

  it('SPW-65 the first read of a rendered view that brings the same view is no change', () => {
    const read = query<StorySnapshot>({ ...writing, rendered: true });
    const first = unconnected(read);
    read.state.data = writing;
    read.recover();
    expect([first, unconnected(read)]).toEqual([2000, 3000]);
  });

  it('SPW-65 work that starts again after it settled starts with the first wait', () => {
    const read = query(writing);
    waits(read, 4);
    read.state.data = { kind: 'story', view: view(passage(1, 'x')) };
    read.recover();
    expect(unconnected(read)).toBe(false);
    read.state.data = writing;
    read.recover();
    expect(unconnected(read)).toBe(2000);
  });

  it('SPW-65 a failed read never brings the next one sooner', () => {
    const read = query(writing);
    const delays = waits(read, 3);
    for (let failure = 0; failure < 3; failure += 1) {
      delays.push(unconnected(read));
      read.fail();
    }
    read.recover();
    delays.push(unconnected(read));
    expect(delays).toEqual([2000, 3000, 5000, 10000, 10000, 10000, 10000]);
  });

  it('SPW-65 reads that fail from the first wait on are made less and less often', () => {
    const read = query(writing);
    const delays = [unconnected(read)];
    for (let failure = 0; failure < 4; failure += 1) {
      read.fail();
      delays.push(unconnected(read));
    }
    expect(delays).toEqual([2000, 3000, 5000, 10000, 10000]);
  });

  it('SPW-26 with an open stream a passage being written is waited for 10 s, whatever was read', () => {
    const read = query(writing);
    const delays: (number | false)[] = [];
    for (let time = 0; time < 5; time += 1) {
      delays.push(storyPollDelay(read, true, 1.1));
      read.recover();
    }
    read.fail();
    delays.push(storyPollDelay(read, true, 1.1));
    expect(delays).toEqual(Array.from({ length: 6 }, () => 10000 * 1.1));
  });

  it('SPW-48 failed reads of a pending picture back off 5 and 10 s, and a success starts again', () => {
    const read = query<StorySnapshot>({ kind: 'story', view: view(pending) });
    const delays = [unconnected(read)];
    for (let failure = 0; failure < 3; failure += 1) {
      read.fail();
      delays.push(unconnected(read));
    }
    read.recover();
    delays.push(unconnected(read));
    expect(delays).toEqual([2000, 5000, 10000, 10000, 5000]);
  });

  it('SPW-48 a pending offered picture is read again, backing off although the time since it was asked for grows', () => {
    const drawn = (askedMsAgo: number): StorySnapshot => ({
      kind: 'story',
      view: view({
        ...passage(1, 'x'),
        pictures: [
          { number: 1, shape: 'square', state: 'pending', askedMsAgo },
        ],
      }),
    });
    const read = query<StorySnapshot>(drawn(0));
    const first = unconnected(read);
    read.state.data = drawn(2000);
    read.recover();
    expect([first, unconnected(read)]).toEqual([2000, 5000]);
  });

  it('SPW-26 SPW-65 a pending picture beside a passage being written does not slow its waits', () => {
    const asked = (askedMsAgo: number): StorySnapshot => ({
      kind: 'story',
      view: view(
        {
          ...passage(1, 'x'),
          pictures: [
            { number: 1, shape: 'square', state: 'pending', askedMsAgo },
          ],
        },
        { continuation: { state: 'writing', activity: 'drafting' } },
      ),
    });
    const read = query<StorySnapshot>(asked(0));
    const delays = [2000, 4000, 6000, 8000, 10000].map((askedMsAgo) => {
      const wait = unconnected(read);
      read.state.data = asked(askedMsAgo);
      read.recover();
      return wait;
    });
    expect(delays).toEqual([2000, 3000, 5000, 10000, 10000]);
  });

  it.each<[string, StorySnapshot | undefined]>([
    ['nothing read yet', undefined],
    ['a refused story', { kind: 'refused' }],
    ['a settled story', { kind: 'story', view: view(passage(1, 'x')) }],
  ])('SPW-65 does not poll %s', (_name, data) => {
    expect(unconnected(query<StorySnapshot>(data))).toBe(false);
  });

  it('SPW-65 stops polling once the owner is refused', () => {
    const read = query<StorySnapshot>(writing);
    read.fail(new ApiError(401, 'unauthenticated'));
    expect(unconnected(read)).toBe(false);
  });

  it('SPW-48 unchanged pending reads back off 2, 5, 10 and 30 s, and a change starts again', () => {
    const read = query<StorySnapshot>({ kind: 'story', view: view(pending) });
    const delays: (number | false)[] = [];
    for (let time = 0; time < 5; time += 1) {
      delays.push(unconnected(read));
      read.recover();
    }
    read.state.data = { kind: 'story', view: view(pending, { title: 'New' }) };
    delays.push(unconnected(read));
    expect(delays).toEqual([2000, 5000, 10000, 30000, 30000, 2000]);
  });

  it.each<[string, PassageRead, number | false]>([
    ['a pending picture', { kind: 'passage', passage: pending }, 2000],
    ['no picture', { kind: 'passage', passage: passage(1, 'x') }, false],
    ['a refused passage', { kind: 'refused' }, false],
  ])('SPW-48 a past passage with %s waits %s', (_name, data, delay) => {
    expect(passagePollDelay(query<PassageRead>(data))).toBe(delay);
  });
});
