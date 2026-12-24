import { act } from '@testing-library/react';

/** The browser shows the page: as it was left (`persisted`), or as a new document. */
export function showPage({ persisted }: { persisted: boolean }) {
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  });
}
