import { useLayoutEffect, useRef, useState } from 'react';

/**
 * A list and the one entry of it that is looked into. Going back brings the list to where it was
 * scrolled, with the focus on that entry (STW-130).
 */
export function useWayBack<Item>() {
  const [opened, setOpened] = useState<Item>();
  /** The list's scrolling region, mounted and hidden meanwhile; it must be able to take the focus. */
  const listRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<{ entry: HTMLElement; top: number }>(null);
  // The list must be shown again before it can be scrolled or take the focus.
  useLayoutEffect(() => {
    if (opened === undefined && listRef.current && leftRef.current) {
      const { entry, top } = leftRef.current;
      listRef.current.scrollTop = top;
      // The list may have been read again meanwhile, without the entry.
      (entry.isConnected ? entry : listRef.current).focus({
        preventScroll: true,
      });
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
