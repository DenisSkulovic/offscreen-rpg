import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import { queryWrapper } from '../../test/fixtures/render';
import { OWNER, passage, RECORD, STORY, view } from '../../test/fixtures/story';
import { useCheckCommand } from './use-check-command';

describe('useCheckCommand', () => {
  it('SPW-12 reads the story once and keeps a record it does not show', async () => {
    const story = serveStory(() => view(passage(1, 'The tide is out.')));
    window.sessionStorage.setItem(RECORD, 'kept');
    const { result } = renderHook(
      () =>
        useCheckCommand({
          storyId: STORY,
          ownerTag: OWNER,
          recordKey: RECORD,
        }),
      { wrapper: queryWrapper(scopedQueryClient()) },
    );
    act(() => {
      result.current.mutate({
        storyId: STORY,
        command: { kind: 'choose', passage: 1, option: 0, maximum: '1' },
      });
    });
    await waitFor(() => {
      expect(result.current.data).toBe('stillUnknown');
    });
    expect(story.reads).toBe(1);
    expect(window.sessionStorage.getItem(RECORD)).toBe('kept');
  });
});
