import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureIds } from '@/src/test/story-fixtures';
import { WebOwnerInactive } from './web-owner';
import { makeBoundOwner, staffRef } from '@/src/test/web-owner-fixture';
import {
  openStoryUpdateStream,
  setStoryUpdateEventSourceFactoryForTests,
  type StoryUpdateEventSource,
} from './story-update-stream';

function requireSource(): FakeEventSource {
  const source = FakeEventSource.instances[0];
  expect(source).toBeDefined();
  if (!source) {
    throw new Error('expected FakeEventSource instance');
  }
  return source;
}

class FakeEventSource implements StoryUpdateEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, Set<(event: MessageEvent<string>) => void>>();
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {
    this.closed = true;
  }

  emitOpen() {
    this.onopen?.(new Event('open'));
  }

  emitError() {
    this.onerror?.(new Event('error'));
  }

  emitStoryUpdate(data: unknown) {
    const event = {
      data: JSON.stringify(data),
    } as MessageEvent<string>;
    for (const listener of this.listeners.get('story-update') ?? []) {
      listener(event);
    }
  }

  emitListenerRecovered() {
    const event = { data: '' } as MessageEvent<string>;
    for (const listener of this.listeners.get('listener-recovered') ?? []) {
      listener(event);
    }
  }
}

function hint(
  overrides: {
    eventId?: string;
    storyId?: string;
    viewVersion?: number;
  } = {},
) {
  return {
    eventId: overrides.eventId ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    storyId: overrides.storyId ?? fixtureIds.storyId,
    viewVersion: overrides.viewVersion ?? 4,
    kind: 'committed-view' as const,
  };
}

afterEach(() => {
  FakeEventSource.instances = [];
  setStoryUpdateEventSourceFactoryForTests(null);
});

function open(
  owner: ReturnType<typeof makeBoundOwner>,
  overrides: Partial<Parameters<typeof openStoryUpdateStream>[0]> = {},
) {
  return openStoryUpdateStream({
    capture: owner.capture,
    storyId: fixtureIds.storyId,
    onOpen: () => undefined,
    onHint: () => undefined,
    onError: () => undefined,
    ...overrides,
  });
}

describe('openStoryUpdateStream', () => {
  it('opens the story updates URL and forwards validated hints', () => {
    setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
    const onOpen = vi.fn();
    const onHint = vi.fn();
    const onError = vi.fn();

    const owner = makeBoundOwner();
    open(owner, { onOpen, onHint, onError });

    const source = requireSource();
    expect(source.url).toBe(
      `/api/web/v1/stories/${fixtureIds.storyId}/updates?ownerTag=${encodeURIComponent(owner.capture.ref.tag)}`,
    );
    source.emitOpen();
    expect(onOpen).toHaveBeenCalledTimes(1);

    const payload = hint({ viewVersion: 5 });
    source.emitStoryUpdate(payload);
    expect(onHint).toHaveBeenCalledTimes(1);
    expect(onHint).toHaveBeenCalledWith(payload);
    expect(onError).not.toHaveBeenCalled();
  });

  it('ignores wrong-story and duplicate or older hints (negative)', () => {
    setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
    const onHint = vi.fn();
    open(makeBoundOwner(), { onHint });
    const source = requireSource();

    source.emitStoryUpdate(
      hint({
        storyId: '99999999-9999-4999-8999-999999999999',
        viewVersion: 9,
      }),
    );
    expect(onHint).not.toHaveBeenCalled();

    const first = hint({
      eventId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      viewVersion: 6,
    });
    source.emitStoryUpdate(first);
    source.emitStoryUpdate(first);
    source.emitStoryUpdate(
      hint({
        eventId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        viewVersion: 5,
      }),
    );
    expect(onHint).toHaveBeenCalledTimes(1);
  });

  it('treats listener-recovered as an authoritative refresh signal', () => {
    setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
    const onOpen = vi.fn();
    open(makeBoundOwner(), { onOpen });
    const source = requireSource();
    source.emitListenerRecovered();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('closes cleanly and stops delivering hints', () => {
    setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
    const onHint = vi.fn();
    const stream = open(makeBoundOwner(), { onHint });
    const source = requireSource();
    stream.close();
    expect(source.closed).toBe(true);
    source.emitStoryUpdate(hint({ viewVersion: 8 }));
    expect(onHint).not.toHaveBeenCalled();
  });
});

describe('openStoryUpdateStream owner binding', () => {
  function factory() {
    setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
  }

  it('URL carries exactly one encoded ownerTag and no owner header or foreign tag material', () => {
    factory();
    const owner = makeBoundOwner();
    open(owner);
    const url = requireSource().url;
    const parsed = new URL(url, 'http://localhost');
    expect(parsed.pathname).toBe(`/api/web/v1/stories/${fixtureIds.storyId}/updates`);
    expect([...parsed.searchParams.keys()]).toEqual(['ownerTag']);
    expect(parsed.searchParams.getAll('ownerTag')).toEqual([owner.capture.ref.tag]);
    expect(url.split('ownerTag=')).toHaveLength(2);
    expect(url.toLowerCase()).not.toContain('x-offscreen-owner');
    expect(url).not.toContain(' ');
  });

  it('refuses a staff owner and an inactive owner without creating a source (negative)', () => {
    factory();
    const staff = makeBoundOwner(staffRef());
    expect(() => open(staff)).toThrow(TypeError);
    const owner = makeBoundOwner();
    owner.fence.suspend();
    expect(() => open(owner)).toThrow(WebOwnerInactive);
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('closes on suspend and on retire and stops delivering hints', () => {
    factory();
    const onHint = vi.fn();
    const suspended = makeBoundOwner();
    open(suspended, { onHint });
    const first = requireSource();
    const listener = [...(first.listeners.get('story-update') ?? [])][0]!;
    suspended.fence.suspend();
    expect(first.closed).toBe(true);
    listener({ data: JSON.stringify(hint({ viewVersion: 9 })) } as MessageEvent<string>);
    expect(onHint).not.toHaveBeenCalled();

    const retired = makeBoundOwner();
    open(retired, { onHint });
    const second = FakeEventSource.instances[1]!;
    retired.fence.retire();
    expect(second.closed).toBe(true);
  });

  it('old-activation hint cannot reach the callback after a same-tag resume (negative)', () => {
    factory();
    const onHint = vi.fn();
    const owner = makeBoundOwner();
    open(owner, { onHint });
    const old = requireSource();
    const listener = [...(old.listeners.get('story-update') ?? [])][0]!;
    owner.fence.suspend();
    expect(owner.fence.resumeSame(owner.capture.ref.tag)).toBe(true);
    listener({ data: JSON.stringify(hint({ viewVersion: 11 })) } as MessageEvent<string>);
    expect(onHint).not.toHaveBeenCalled();
  });

  it('onerror closes the source once and does not reopen by itself (negative)', () => {
    factory();
    const onError = vi.fn();
    open(makeBoundOwner(), { onError });
    const source = requireSource();
    source.emitError();
    source.emitError();
    expect(source.closed).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('malformed hints are ignored without throwing and dedupe is unchanged', () => {
    factory();
    const onHint = vi.fn();
    open(makeBoundOwner(), { onHint });
    const source = requireSource();
    const listeners = [...(source.listeners.get('story-update') ?? [])];
    for (const data of ['not json', '{}', JSON.stringify({ ...hint(), kind: 'other' })]) {
      listeners[0]!({ data } as MessageEvent<string>);
    }
    expect(onHint).not.toHaveBeenCalled();
    source.emitStoryUpdate(hint({ eventId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', viewVersion: 5 }));
    source.emitStoryUpdate(hint({ eventId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', viewVersion: 6 }));
    expect(onHint).toHaveBeenCalledTimes(1);
  });
});

