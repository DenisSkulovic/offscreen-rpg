import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { servePost } from '../../test/fixtures/api';
import { queryWrapper } from '../../test/fixtures/render';
import { accepted, OWNER, RECORD, STORY } from '../../test/fixtures/story';
import { useSendCommand } from './use-send-command';

describe('useSendCommand', () => {
  it('SPW-9 records the command before it leaves and clears it once accepted', async () => {
    const sent = servePost('passages/1/choice', accepted);
    const onSettled = vi.fn();
    const { result } = renderHook(
      () =>
        useSendCommand({
          storyId: STORY,
          ownerTag: OWNER,
          recordKey: RECORD,
          onSettled,
        }),
      { wrapper: queryWrapper(scopedQueryClient()) },
    );
    act(() => {
      result.current.mutate({
        kind: 'choose',
        passage: 1,
        option: 0,
        maximum: '1',
      });
    });
    await waitFor(() => {
      expect(onSettled).toHaveBeenCalled();
    });
    expect(sent.map(({ stored }) => stored !== null)).toEqual([true]);
    expect(window.sessionStorage.getItem(RECORD)).toBeNull();
  });
});
