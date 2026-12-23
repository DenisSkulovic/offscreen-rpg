import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAccountAction } from './use-account-action';

/** An attempt that stays open until the case settles it. */
function deferredRun() {
  const open: ((leaving: boolean) => void)[] = [];
  const run = vi.fn(
    () => new Promise<boolean>((resolve) => open.push(resolve)),
  );
  const settle = async (leaving: boolean) => {
    await act(async () => {
      await Promise.resolve();
      open.shift()?.(leaving);
    });
  };
  return { run, settle };
}

/** A focused button the hook may hand focus back to. */
function focusedButton() {
  const button = document.body.appendChild(document.createElement('button'));
  button.focus();
  return button;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('useAccountAction', () => {
  it('AW-2 AW-8 runs one attempt at a time and stays pending once the browser leaves', async () => {
    const { run, settle } = deferredRun();
    const { result } = renderHook(() => useAccountAction(run));
    act(() => {
      result.current.start();
      result.current.start();
    });
    expect(result.current.pending).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await settle(true);
    act(() => {
      result.current.start();
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ pending: true, failed: false });
  });

  it('AW-3 AW-7 reports a failed or thrown attempt and clears it on the retry', async () => {
    const run = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(false)
      .mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useAccountAction(run));
    for (const attempt of [1, 2]) {
      act(() => {
        result.current.start();
      });
      await waitFor(() => {
        expect(result.current).toMatchObject({ pending: false, failed: true });
      });
      expect(run).toHaveBeenCalledTimes(attempt);
    }
    act(() => {
      result.current.start();
    });
    expect(result.current).toMatchObject({ pending: true, failed: false });
  });

  it('AW-14 returns focus to the control only if nothing else was pressed meanwhile', async () => {
    const { run, settle } = deferredRun();
    const { result } = renderHook(() => useAccountAction(run));
    const button = focusedButton();
    result.current.buttonRef.current = button;

    act(() => {
      result.current.start();
    });
    button.blur();
    await settle(false);
    expect(button).toHaveFocus();

    act(() => {
      result.current.start();
    });
    button.blur();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await settle(false);
    expect(button).not.toHaveFocus();
  });

  it('AW-14 stops watching the document when the control unmounts', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() =>
      useAccountAction(() => Promise.resolve(true)),
    );
    const watched = added.mock.calls.filter(([type]) =>
      ['focusin', 'pointerdown'].includes(type),
    );
    expect(watched).toHaveLength(2);
    unmount();
    for (const [type, listener] of watched) {
      expect(removed).toHaveBeenCalledWith(type, listener);
    }
  });
});
