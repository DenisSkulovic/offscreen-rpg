import { renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { askBeforeLeaving, useLeaveWarning } from './use-leave-warning';

const hold = (initial: string | null) =>
  renderHook(
    ({ message }) => {
      useLeaveWarning(message);
    },
    { initialProps: { message: initial }, wrapper: StrictMode },
  );

/** What the browser and a link ask, and whether the link is followed when the answer is `answer`. */
function leave(answer: boolean) {
  const closing = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(closing);
  // happy-dom has no `confirm` of its own.
  const confirm = vi.fn(() => answer);
  vi.stubGlobal('confirm', confirm);
  const preventDefault = vi.fn();
  askBeforeLeaving({ preventDefault });
  return {
    browserAsks: closing.defaultPrevented,
    asked: confirm.mock.calls,
    followed: preventDefault.mock.calls.length === 0,
  };
}
const FREE = { browserAsks: false, asked: [], followed: true };

describe('useLeaveWarning', () => {
  it('DS-56 asks only while there is a sentence and its component is there', () => {
    const hook = hold(null);
    expect(leave(false)).toEqual(FREE);
    hook.rerender({ message: 'Leave the text?' });
    expect(leave(false)).toEqual({
      browserAsks: true,
      asked: [['Leave the text?']],
      followed: false,
    });
    expect(leave(true).followed).toBe(true);
    hook.rerender({ message: null });
    expect(leave(false)).toEqual(FREE);
    hook.rerender({ message: 'Leave the text?' });
    hook.unmount();
    expect(leave(false)).toEqual(FREE);
  });

  it('DS-56 several warnings are one question, each sentence once, and each goes with its own component', () => {
    const [limit, freeze, text] = [
      hold('A change is open.'),
      hold('A change is open.'),
      hold('Text is unsaved.'),
    ];
    expect(leave(true).asked).toEqual([
      ['A change is open.\nText is unsaved.'],
    ]);
    limit.unmount();
    text.unmount();
    expect(leave(true).asked).toEqual([['A change is open.']]);
    freeze.unmount();
    expect(leave(false)).toEqual(FREE);
  });
});
