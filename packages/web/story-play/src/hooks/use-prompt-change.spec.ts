import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { held, servePost, serveStory } from '../../test/fixtures/api';
import { queryWrapper } from '../../test/fixtures/render';
import { OWNER, STORY, view } from '../../test/fixtures/story';
import { usePromptChange } from './use-prompt-change';

describe('usePromptChange', () => {
  it('SPW-100 sends one change at a time, keeps no record and hands back what was saved', async () => {
    serveStory(() => view(null));
    const answer = held(() => HttpResponse.json({ revision: 2 }));
    const sent = servePost('prompt', answer.respond);
    const onSaved = vi.fn();
    const { result } = renderHook(
      () => usePromptChange({ ownerTag: OWNER, storyId: STORY, onSaved }),
      { wrapper: queryWrapper(scopedQueryClient()) },
    );
    const wanted = { kind: 'save', revision: 1, prompt: 'A boat.' } as const;
    act(() => {
      result.current.send(wanted);
    });
    await waitFor(() => {
      expect(result.current.pending).toEqual(wanted);
    });
    act(() => {
      result.current.send(wanted);
    });
    answer.release();
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledExactlyOnceWith({
        revision: 2,
        prompt: 'A boat.',
      });
    });
    expect(sent).toHaveLength(1);
    expect(window.sessionStorage).toHaveLength(0);
  });
});
