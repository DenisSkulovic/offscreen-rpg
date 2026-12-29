import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { queryWrapper } from '../../test/fixtures/render';
import { API, OWNER, STORY, view } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { useStoryPrompt } from './use-story-prompt';

const waiting = view(null, {
  setup: {
    current: 1,
    decisionOpen: false,
    commands: { changePrompt: { revision: 1 } },
  },
});

describe('useStoryPrompt', () => {
  it('SPW-90 SPW-99 keeps a typed text for its session only, and drops it where it is the saved one', async () => {
    server.use(
      http.get(`${API}/prompts`, () =>
        HttpResponse.json({ current: { revision: 1, prompt: 'A lamp.' } }),
      ),
    );
    const { result, rerender } = renderHook(
      (ownerTag: string) =>
        useStoryPrompt({ ownerTag, storyId: STORY, view: waiting }),
      {
        initialProps: OWNER,
        wrapper: queryWrapper(scopedQueryClient()),
      },
    );
    await waitFor(() => {
      expect(result.current.prompts).toBeDefined();
    });
    act(() => {
      result.current.edit('A boat.');
    });
    expect(result.current.draft).toBe('A boat.');
    rerender('v1.another.tag');
    expect(result.current.draft).toBeNull();
    rerender(OWNER);
    act(() => {
      result.current.edit('A lamp.');
    });
    expect(result.current.draft).toBeNull();
  });
});
