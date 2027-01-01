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

/** An entry that is not on the page yet; `arrive` puts it there. */
function awaitEntry(scrolledBy: number) {
  window.history.replaceState(null, '', '#entry-3');
  vi.stubGlobal('scrollY', scrolledBy);
  const entry = document.createElement('li');
  entry.id = 'entry-3';
  onTestFinished(() => {
    entry.remove();
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  });
  return {
    scrolled: vi.spyOn(entry, 'scrollIntoView'),
    arrive: () => document.body.appendChild(entry),
  };
}

const render = (first: ReturnType<typeof read>) =>
  renderHook(
    (journal) => {
      useJournalEntry(journal);
    },
    { initialProps: first },
  );

/** The hook looks at the page one frame after it arrived. */
const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(resolve));

describe('useJournalEntry', () => {
  it('SPW-30 shows the named entry once, and then leaves the page alone', async () => {
    const scrolled = arrange('#entry-3');
    const { rerender } = render(read());
    await nextFrame();
    const times = scrolled.mock.calls.length;
    expect(times).toBeGreaterThan(0);
    rerender(read());
    await nextFrame();
    expect(scrolled).toHaveBeenCalledTimes(times);
  });

  it('SPW-30 leaves a page that is already scrolled where it is', async () => {
    const scrolled = arrange('#entry-3', 500);
    render(read());
    await nextFrame();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('SPW-30 leaves the position that the browser restores as the page arrives', async () => {
    const scrolled = arrange('#entry-3');
    render(read());
    // The browser's Back restores it after React has rendered the page and run its effects.
    vi.stubGlobal('scrollY', 400);
    await nextFrame();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it.each([0, 500])(
    'SPW-30 goes to an entry that arrives late on a page left at %i',
    async (scrolledBy) => {
      const { scrolled, arrive } = awaitEntry(scrolledBy);
      const { rerender } = render(read(true));
      arrive();
      rerender(read());
      await nextFrame();
      expect(scrolled).toHaveBeenCalled();
    },
  );

  it('SPW-30 leaves the page where the reader moved it while the entry was on its way', async () => {
    const { scrolled, arrive } = awaitEntry(0);
    const { rerender } = render(read(true));
    vi.stubGlobal('scrollY', 300);
    arrive();
    rerender(read());
    await nextFrame();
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
