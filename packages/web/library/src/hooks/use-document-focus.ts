'use client';

import { useEffect, useRef } from 'react';

/**
 * Lets an opened document take the focus, and gives it back to the document's link in the list when
 * it is closed (LW-39). Returns the ref of the document's heading.
 */
export function useDocumentFocus(passage: number, openId: string | undefined) {
  // The document whose heading had the focus; one that is open on arrival counts as served.
  const servedRef = useRef(openId);
  const lastRef = useRef({ passage, openId });

  useEffect(() => {
    const before = lastRef.current;
    lastRef.current = { passage, openId };
    if (openId !== undefined) {
      return;
    }
    servedRef.current = undefined;
    // Another passage closes the document too: the focus stays at the choice of passage.
    if (before.openId !== undefined && before.passage === passage) {
      focusListLink(before.openId);
    }
  }, [passage, openId]);

  return (heading: HTMLElement | null) => {
    if (heading && servedRef.current !== openId) {
      servedRef.current = openId;
      heading.focus();
    }
  };
}

function focusListLink(documentId: string) {
  const items = [...document.querySelectorAll<HTMLElement>('[data-document]')];
  items
    .find((item) => item.dataset.document === documentId)
    ?.querySelector('a')
    ?.focus();
}
