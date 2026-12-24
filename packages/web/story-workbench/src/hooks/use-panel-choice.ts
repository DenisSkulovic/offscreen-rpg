'use client';

import { useState, useSyncExternalStore } from 'react';
import { ALL_OPEN, type OpenPanels, parsePanels } from '../panels';

/** Only which panels are open is remembered. Nothing read from a story is stored. */
const SAVED_PANELS_KEY = 'offscreen.workbench.panels';

function subscribeToSavedPanels(listener: () => void) {
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener('storage', listener);
  };
}

function readSavedPanels(): string | null {
  try {
    return window.localStorage.getItem(SAVED_PANELS_KEY);
  } catch {
    return null;
  }
}

function savePanels(open: OpenPanels) {
  try {
    window.localStorage.setItem(SAVED_PANELS_KEY, JSON.stringify(open));
  } catch {
    // Storage is full or blocked: the choice lasts while this screen is shown.
  }
}

export interface PanelChoice {
  open: OpenPanels;
  choose: (next: OpenPanels) => void;
}

/**
 * Which panels are open. The deep link starts with both; embedded panels follow the saved
 * choice (none on the server render, which has no storage) until one is made here.
 */
export function usePanelChoice(standalone: boolean): PanelChoice {
  const [chosen, setChosen] = useState<OpenPanels>();
  const saved = parsePanels(
    useSyncExternalStore(subscribeToSavedPanels, readSavedPanels, () => null),
  );
  const choose = (next: OpenPanels) => {
    setChosen(next);
    if (!standalone) {
      savePanels(next);
    }
  };
  return { open: chosen ?? (standalone ? ALL_OPEN : saved), choose };
}
