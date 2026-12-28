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
      // Served also when the reader moved on: a later version must not take the focus either.
      servedRef.current = openId;
      if (isStillAtTheList()) {
        heading.focus();
      }
    }
  };
}

/** The focus is where opening left it: nowhere, or on a link of the list (LW-40). */
function isStillAtTheList() {
  const focused = document.activeElement;
  return (
    focused === document.body || Boolean(focused?.closest('[data-document]'))
  );
}

/** The document's link, or the list's heading where the list has none for it (LW-39). */
function focusListLink(documentId: string) {
  const items = [...document.querySelectorAll<HTMLElement>('[data-document]')];
  const link = items
    .find((item) => item.dataset.document === documentId)
    ?.querySelector('a');
  const heading = document.querySelector<HTMLElement>('[data-list-heading]');
  (link ?? heading)?.focus();
}
