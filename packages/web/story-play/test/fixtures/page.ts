import { screen } from '@testing-library/react';

/** The title of a page that has one main region and one level-one heading (SPW-52); fails on any other. */
export function pageTitle(): string | null {
  screen.getByRole('main');
  return screen.getByRole('heading', { level: 1 }).textContent;
}

/** Whether `later` stands after `earlier`, so that its arrival does not move it. */
export const isAfter = (later: Node, earlier: Node): boolean =>
  (earlier.compareDocumentPosition(later) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;
