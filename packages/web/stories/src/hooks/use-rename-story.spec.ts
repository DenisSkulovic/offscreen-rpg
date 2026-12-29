import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { id, OWNER_TAG } from '../../test/fixtures/api';
import { server } from '../../test/server';
import { useRenameStory } from './use-rename-story';

describe('useRenameStory', () => {
  it('STW-111 sends a name once, however often it is pressed before the answer', async () => {
    let sent = 0;
    server.use(
      http.put('*/api/stories/:storyId/name', () => {
        sent += 1;
        return HttpResponse.json({ name: 'B' });
      }),
    );
    const client = new QueryClient();
    const saved = vi.fn();
    const { result } = renderHook(
      () => useRenameStory({ ownerTag: OWNER_TAG, storyId: id(1) }),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    act(() => {
      result.current.save({ name: 'B', replaces: 'A' }, saved);
      result.current.save({ name: 'B', replaces: 'A' }, saved);
    });
    await waitFor(() => {
      expect(saved).toHaveBeenCalledOnce();
    });
    expect(sent).toBe(1);
  });
});
