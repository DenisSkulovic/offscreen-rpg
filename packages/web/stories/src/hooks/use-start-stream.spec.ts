import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { id, OWNER_TAG } from '../../test/fixtures/api';
import {
  FakeEventSource,
  openStream,
  openStreams,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { renderScopedHook } from '../../test/fixtures/render';
import { startStateOptions } from '../queries';
import { useStartStream } from './use-start-stream';

const listen = (storyId: string | undefined) =>
  renderScopedHook(
    () => {
      useStartStream(OWNER_TAG, id(9), storyId);
    },
    undefined,
    true,
  );

describe('useStartStream', () => {
  beforeEach(stubEventSource);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('STW-92 opens no stream without a story', () => {
    listen(undefined);
    expect(FakeEventSource.opened).toHaveLength(0);
  });

  it('STW-92 keeps one stream, and each message reads the start again', () => {
    const { client, unmount } = listen(id(3));
    const invalidated = vi.spyOn(client, 'invalidateQueries');
    expect(openStreams()).toHaveLength(1);
    openStream().send(id(3));
    expect(invalidated).toHaveBeenCalledWith({
      queryKey: startStateOptions(OWNER_TAG, id(9)).queryKey,
    });
    unmount();
    expect(openStreams()).toHaveLength(0);
  });
});
