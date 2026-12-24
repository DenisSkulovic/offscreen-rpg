import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installEventSource,
  ready,
  stream,
} from '../test/fixtures/event-source';
import { OWNER_TAG, STORY } from '../test/fixtures/evidence';
import { DevStream } from './dev-stream';

beforeEach(installEventSource);

describe('DevStream', () => {
  it('SWB-7 is live only after ready, and reports nothing once closed', () => {
    const listener = {
      setConnection: vi.fn(),
      setPreview: vi.fn(),
      setPreviewUnavailable: vi.fn(),
    };
    const connection = new DevStream(
      new QueryClient(),
      { storyId: STORY, ownerTag: OWNER_TAG },
      listener,
    );
    stream().emit(ready);
    expect(listener.setConnection).toHaveBeenLastCalledWith('live');
    const source = stream();
    connection.close();
    source.emit(ready);
    expect(listener.setConnection).toHaveBeenCalledOnce();
  });
});
