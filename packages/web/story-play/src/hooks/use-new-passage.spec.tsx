import type { StoryView } from '@offscreen/story-play/schemas';
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { passage, view } from '../../test/fixtures/story';
import { useNewPassage } from './use-new-passage';

/** happy-dom lays nothing out, so where the heading is on the page is stated. */
function headingAt(top: number) {
  const heading = document.createElement('h2');
  vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, top),
  );
  return { current: heading };
}

function reading(top: number, first: StoryView | undefined) {
  const heading = headingAt(top);
  return renderHook(
    (shown: StoryView | undefined) => useNewPassage(shown, heading),
    { initialProps: first, wrapper: StrictMode },
  );
}

const one = view(passage(1, 'x'));
const two = view(passage(2, 'y'));

describe('useNewPassage', () => {
  it('SPW-27 offers a newer passage to a reader elsewhere on the page, until taken', () => {
    const { result, rerender } = reading(-500, one);
    expect(result.current).toMatchObject({ settled: false, offered: false });
    rerender(two);
    expect(result.current).toMatchObject({ settled: true, offered: true });
    act(() => {
      result.current.dismiss();
    });
    expect(result.current).toMatchObject({ settled: true, offered: false });
  });

  it('SPW-27 withdraws the offer once the passage comes into view', () => {
    let seen: () => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(notify: () => void) {
          seen = notify;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const heading = document.createElement('h2');
    const box = vi.spyOn(heading, 'getBoundingClientRect');
    box.mockReturnValue(new DOMRect(0, -500));
    const { result, rerender } = renderHook(
      (shown: StoryView) => useNewPassage(shown, { current: heading }),
      { initialProps: one, wrapper: StrictMode },
    );
    rerender(two);
    // Still above the screen: scrolled past, not reached.
    act(() => {
      seen();
    });
    expect(result.current.offered).toBe(true);
    box.mockReturnValue(new DOMRect(0, 10));
    act(() => {
      seen();
    });
    expect(result.current.offered).toBe(false);
    vi.unstubAllGlobals();
  });

  it('SPW-27 offers nothing to a reader at the top of the passage', () => {
    const { result, rerender } = reading(10, one);
    rerender(two);
    expect(result.current).toMatchObject({ settled: true, offered: false });
  });

  it('SPW-27 offers nothing for the passage the screen opened on, even once it was read late', () => {
    const { result, rerender } = reading(-500, undefined);
    rerender(one);
    expect(result.current).toMatchObject({ settled: false, offered: false });
  });

  it('SPW-44 SPW-27 offers the first passage of a story that opened without one', () => {
    const { result, rerender } = reading(-500, view(null));
    expect(result.current.settled).toBe(false);
    rerender(one);
    expect(result.current).toMatchObject({ settled: true, offered: true });
  });
});
