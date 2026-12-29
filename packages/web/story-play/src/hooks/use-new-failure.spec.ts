import type { StoryView } from '@offscreen/story-play/schemas';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { uuid, view } from '../../test/fixtures/story';
import type { StorySnapshot } from '../queries';
import { useNewFailure } from './use-new-failure';

const story = (continuation: StoryView['continuation']): StorySnapshot => ({
  kind: 'story',
  view: view(null, { continuation }),
});
const failed = (attempt?: number) =>
  story({
    state: 'failed',
    reason: 'deadline',
    ...(attempt !== undefined && {
      retry: { attemptId: uuid(attempt), maximum: '1' },
    }),
  });
const writing = story({ state: 'writing', activity: 'drafting' });

function reads(first: StorySnapshot | undefined) {
  const hook = renderHook(useNewFailure, { initialProps: first });
  return (next: StorySnapshot) => {
    hook.rerender(next);
    return hook.result.current?.count ?? null;
  };
}

describe('useNewFailure', () => {
  it('SPW-80 does not tell the failure that stood when the page was opened', () => {
    const read = reads(failed(1));
    expect(read(failed(1))).toBeNull();
    expect(read(failed())).toBeNull();
  });

  it('SPW-80 SPW-102 counts each failure once, with or without a retry', () => {
    const read = reads(undefined);
    read(writing);
    expect(read(failed())).toBe(1);
    expect(read(failed(1))).toBe(1);
    expect(read(writing)).toBeNull();
    expect(read(failed(2))).toBe(2);
  });
});
