import { useLayoutEffect, useRef, useState } from 'react';

/**
 * A list and the one entry of it that is looked into. Going back brings the list to where it was
 * scrolled, with the focus on that entry (STW-130).
 */
export function useWayBack<Item>() {
  const [opened, setOpened] = useState<Item>();
  /** The scrolling region of the list, which stays mounted and hidden meanwhile. */
  const listRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<{ entry: HTMLElement; top: number }>(null);
  // The list must be shown again before it can be scrolled or take the focus.
  useLayoutEffect(() => {
    if (opened === undefined && listRef.current && leftRef.current) {
      listRef.current.scrollTop = leftRef.current.top;
      leftRef.current.entry.focus({ preventScroll: true });
    }
  }, [opened]);
  return {
    opened,
    listRef,
    open: (item: Item, entry: HTMLElement) => {
      leftRef.current = { entry, top: listRef.current?.scrollTop ?? 0 };
      setOpened(() => item);
    },
    back: () => {
      setOpened(undefined);
    },
  };
}
