import type { Passage } from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import type { QueryState } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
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

describe('poll delay', () => {
  it('SPW-65 failed reads back off 2, 5 and 10 s, and a success starts again', () => {
    const read = query<StorySnapshot>(writing);
    const delays = [storyPollDelay(read)];
    for (let failure = 0; failure < 3; failure += 1) {
      read.fail();
      delays.push(storyPollDelay(read));
    }
    read.recover();
    delays.push(storyPollDelay(read));
    read.fail();
    delays.push(storyPollDelay(read));
    expect(delays).toEqual([2000, 5000, 10000, 10000, 2000, 5000]);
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
    const first = storyPollDelay(read);
    read.state.data = drawn(2000);
    read.recover();
    expect([first, storyPollDelay(read)]).toEqual([2000, 5000]);
  });

  it('SPW-26 SPW-48 a passage being written is read again without backing off, also beside a pending picture', () => {
    const read = query<StorySnapshot>({
      kind: 'story',
      view: view(pending, {
        continuation: { state: 'writing', activity: 'drafting' },
      }),
    });
    const delays: (number | false)[] = [];
    for (let time = 0; time < 5; time += 1) {
      delays.push(storyPollDelay(read));
      read.recover();
    }
    expect(delays).toEqual([2000, 2000, 2000, 2000, 2000]);
  });

  it.each<[string, StorySnapshot | undefined]>([
    ['nothing read yet', undefined],
    ['a refused story', { kind: 'refused' }],
    ['a settled story', { kind: 'story', view: view(passage(1, 'x')) }],
  ])('SPW-65 does not poll %s', (_name, data) => {
    expect(storyPollDelay(query<StorySnapshot>(data))).toBe(false);
  });

  it('SPW-65 stops polling once the owner is refused', () => {
    const read = query<StorySnapshot>(writing);
    read.fail(new ApiError(401, 'unauthenticated'));
    expect(storyPollDelay(read)).toBe(false);
  });

  it('SPW-48 unchanged pending reads back off 2, 5, 10 and 30 s, and a change starts again', () => {
    const read = query<StorySnapshot>({ kind: 'story', view: view(pending) });
    const delays: (number | false)[] = [];
    for (let time = 0; time < 5; time += 1) {
      delays.push(storyPollDelay(read));
      read.recover();
    }
    read.state.data = { kind: 'story', view: view(pending, { title: 'New' }) };
    delays.push(storyPollDelay(read));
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
