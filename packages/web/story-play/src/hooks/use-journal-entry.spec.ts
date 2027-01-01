import { renderHook } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { useJournalEntry } from './use-journal-entry';

/** A journal whose pages have been read, whose entries 3 and 4 are on the page. */
const read = (isFetching = false) => ({
  data: {
    pages: [{ kind: 'page' as const, items: [{ number: 4 }, { number: 3 }] }],
  },
  hasNextPage: true,
  isFetching,
  isError: false,
  fetchNextPage: vi.fn(() => Promise.resolve()),
});

function arrange(hash: string, scrolledBy = 0) {
  window.history.replaceState(null, '', hash);
  vi.stubGlobal('scrollY', scrolledBy);
  const entry = document.body.appendChild(document.createElement('li'));
  entry.id = 'entry-3';
  onTestFinished(() => {
    entry.remove();
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  });
  return vi.spyOn(entry, 'scrollIntoView');
}

const render = (first: ReturnType<typeof read>) =>
  renderHook(
    (journal) => {
      useJournalEntry(journal);
    },
    { initialProps: first },
  );

describe('useJournalEntry', () => {
  it('SPW-30 shows the named entry once, and then leaves the page alone', () => {
    const scrolled = arrange('#entry-3');
    const { rerender } = render(read());
    const times = scrolled.mock.calls.length;
    expect(times).toBeGreaterThan(0);
    rerender(read());
    expect(scrolled).toHaveBeenCalledTimes(times);
  });

  it('SPW-30 leaves a page that is already scrolled where it is', () => {
    const scrolled = arrange('#entry-3', 500);
    render(read());
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('SPW-30 reads the next page only for an entry that is still to come', () => {
    arrange('#entry-2');
    const journal = read();
    render(journal);
    expect(journal.fetchNextPage).toHaveBeenCalled();
  });

  it('SPW-30 reads nothing while a read is under way', () => {
    arrange('#entry-2');
    const journal = read(true);
    render(journal);
    expect(journal.fetchNextPage).not.toHaveBeenCalled();
  });
});
